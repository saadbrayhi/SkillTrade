import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getAppOrigin, getInternalDestination } from "@/lib/app-url";
import { escapeEmailHtml, sendEmail } from "@/lib/email";

const batchSize = 12;
const maxAttempts = 5;
const leaseSeconds = 300;
const retryWindowHours = 23;

export async function claimReminders(token: string) {
    return prisma.$queryRaw<{ id: string }[]>`
        WITH candidates AS (
            SELECT "id"
            FROM "Notification"
            WHERE "type" IN ('MESSAGE_RECEIVED', 'APPLICATION_RECEIVED')
              AND NOT "isRead"
              AND "delayedEmailSentAt" IS NULL
              AND "delayedEmailStatus" IN ('PENDING', 'PROCESSING')
              AND "createdAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - interval '10 minutes'
              AND "delayedEmailAvailableAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
              AND "delayedEmailAttempts" < ${maxAttempts}
              AND ("delayedEmailFirstAttemptAt" IS NULL OR
                   "delayedEmailFirstAttemptAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
                      - make_interval(hours => ${retryWindowHours}::int))
            ORDER BY "delayedEmailAvailableAt", "createdAt", "id"
            LIMIT ${batchSize}
            FOR UPDATE SKIP LOCKED
        ), claimed AS (
            UPDATE "Notification" AS notification
            SET "delayedEmailStatus" = 'PROCESSING',
                "delayedEmailClaimToken" = ${token},
                "delayedEmailAvailableAt" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
                    + make_interval(secs => ${leaseSeconds}::double precision),
                "delayedEmailFirstAttemptAt" = COALESCE("delayedEmailFirstAttemptAt", CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
                "delayedEmailAttempts" = "delayedEmailAttempts" + 1
            FROM candidates
            WHERE notification."id" = candidates."id"
            RETURNING notification."id", notification."createdAt"
        )
        SELECT "id" FROM claimed ORDER BY "createdAt", "id"
    `;
}

export async function deliverReminders(deliver: typeof sendEmail = sendEmail) {
    const origin = getAppOrigin();
    const token = randomUUID();

    // An exhausted or too-old abandoned claim needs operator review rather than another send.
    const exhausted = await prisma.notification.updateMany({
        where: {
            delayedEmailStatus: { in: ["PENDING", "PROCESSING"] },
            delayedEmailAvailableAt: { lte: new Date() },
            delayedEmailSentAt: null,
            OR: [
                { delayedEmailAttempts: { gte: maxAttempts } },
                { delayedEmailFirstAttemptAt: { lte: new Date(Date.now() - retryWindowHours * 3600_000) } },
            ],
        },
        data: { delayedEmailStatus: "FAILED", delayedEmailClaimToken: null, delayedEmailLastError: "retry_limit" },
    });
    const claims = await claimReminders(token);
    const counts = { sent: 0, retried: 0, failed: exhausted.count, skipped: 0 };

    for (const { id } of claims) {
        const lease = {
            id,
            delayedEmailStatus: "PROCESSING" as const,
            delayedEmailClaimToken: token,
            delayedEmailAvailableAt: { gt: new Date() },
        };
        const notification = await prisma.notification.findFirst({
            where: { ...lease, isRead: false },
            select: {
                type: true,
                message: true,
                link: true,
                delayedEmailAttempts: true,
                user: { select: { email: true } },
            },
        });
        if (!notification) {
            await prisma.notification.updateMany({
                where: { ...lease, isRead: true },
                data: { delayedEmailStatus: "PENDING", delayedEmailClaimToken: null },
            });
            counts.skipped++;
            continue;
        }

        const isMessage = notification.type === "MESSAGE_RECEIVED";
        const subject = isMessage ? "You have unread messages on SkillTrade" : "New application for your proposal";
        const link = getInternalDestination(notification.link, origin);
        const result = await deliver({
            to: notification.user.email,
            subject,
            idempotencyKey: `unread-notification/${id}`,
            html: `<h2>${subject}</h2><p>${escapeEmailHtml(notification.message)}</p>
                <p><a href="${escapeEmailHtml(link.href)}">Open SkillTrade</a></p>`,
            text: `${notification.message}\n\nOpen SkillTrade: ${link.href}`,
        });

        // Recheck lease ownership at the time of the write.
        const currentLease = { ...lease, delayedEmailAvailableAt: { gt: new Date() } };
        if (result.success && !result.simulated) {
            const updated = await prisma.notification.updateMany({
                where: currentLease,
                data: {
                    delayedEmailStatus: "SENT",
                    delayedEmailSentAt: new Date(),
                    delayedEmailClaimToken: null,
                    delayedEmailLastError: null,
                },
            });
            counts.sent += updated.count;
            counts.skipped += 1 - updated.count;
            continue;
        }

        const terminal = notification.delayedEmailAttempts >= maxAttempts || (!result.success && !result.retryable);
        const backoff = 5 * 60_000 * 2 ** (notification.delayedEmailAttempts - 1);
        const updated = await prisma.notification.updateMany({
            where: currentLease,
            data: {
                delayedEmailStatus: terminal ? "FAILED" : "PENDING",
                delayedEmailAvailableAt: new Date(Date.now() + backoff),
                delayedEmailClaimToken: null,
                delayedEmailLastError: result.success ? "delivery_unconfigured" : result.code,
            },
        });
        if (updated.count === 0) counts.skipped++;
        else if (terminal) counts.failed++;
        else counts.retried++;
    }
    return counts;
}
