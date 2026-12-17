import { randomUUID } from "node:crypto";
import { strict as assert } from "node:assert";
import { after, mock, test } from "node:test";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (databaseUrl) {
    const url = new URL(databaseUrl);
    assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) && /^\/skilltrade_\w*test$/.test(url.pathname),
        "Use a disposable localhost database named skilltrade_*test.");
    process.env.DATABASE_URL = databaseUrl;
    process.env.DIRECT_URL = databaseUrl;
    process.env.NODE_ENV = "test";
    process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com";
    process.env.RESEND_API_KEY = "test-only-provider-value";
    process.env.RESEND_FROM_EMAIL = "from@example.com";
    process.env.CONTACT_EMAIL = "contact@example.com";
    process.env.RATE_LIMIT_SECRET = "test-only-secret-for-rate-limiting";
    process.env.CRON_SECRET = "test-only-cron-credential";
}

let signedInUser;
const skip = !databaseUrl && "TEST_DATABASE_URL is required for isolated PostgreSQL integration checks";
let prisma;
let deliverReminders;
let claimReminders;
const notificationFixtures = [];

if (databaseUrl) {
    mock.module(new URL("../src/lib/auth.ts", import.meta.url).href, {
        exports: { getCurrentUserId: async () => signedInUser },
    });
    mock.module("next/headers.js", { exports: { headers: async () => new Headers() } });
    mock.module("next/cache.js", { exports: { revalidatePath: () => {}, updateTag: () => {}, unstable_cache: callback => callback } });
    ({ prisma } = await import("../src/lib/prisma.ts"));
    ({ deliverReminders, claimReminders } = await import("../src/lib/reminder-delivery.ts"));
    after(async () => {
        try {
            await prisma.user.deleteMany({ where: { id: { in: notificationFixtures } } });
        } finally {
            await prisma.$disconnect();
        }
    });
}

async function seedNotification(overrides = {}) {
    const id = randomUUID();
    const user = await prisma.user.create({ data: { email: `${id}@example.com` } });
    notificationFixtures.push(user.id);
    return prisma.notification.create({ data: {
        id,
        userId: user.id,
        type: "MESSAGE_RECEIVED",
        message: "Peer update",
        link: "/dashboard?tab=active-swaps",
        createdAt: new Date(Date.now() - 20 * 60_000),
        ...overrides,
    } });
}

test("concurrent workers deliver one reminder and omit read, recent and unrelated notifications", { skip }, async () => {
    const target = await seedNotification();
    const ineligible = [
        await seedNotification({ isRead: true }),
        await seedNotification({ createdAt: new Date() }),
        await seedNotification({ type: "UNRELATED" }),
    ];
    const delivered = [];
    const sender = async email => {
        delivered.push(email.idempotencyKey);
        await new Promise(resolve => setTimeout(resolve, 40));
        return { success: true, simulated: false };
    };

    const runs = await Promise.all([deliverReminders(sender), deliverReminders(sender)]);
    assert.deepEqual(delivered, [`unread-notification/${target.id}`]);
    assert.equal(runs[0].sent + runs[1].sent, 1);
    const stored = await prisma.notification.findUniqueOrThrow({ where: { id: target.id } });
    assert.equal(stored.delayedEmailStatus, "SENT");
    assert.ok(stored.delayedEmailSentAt);
    assert.equal(stored.delayedEmailAttempts, 1);
    for (const row of ineligible) {
        assert.equal((await prisma.notification.findUniqueOrThrow({ where: { id: row.id } })).delayedEmailAttempts, 0);
    }
});

test("retryable failures back off, then retry with the same key; permanent failures stop", { skip }, async () => {
    const target = await seedNotification();
    const keys = [];
    const failed = await deliverReminders(async email => {
        keys.push(email.idempotencyKey);
        return { success: false, retryable: true, code: "provider_unavailable" };
    });
    assert.equal(failed.retried, 1);
    const pending = await prisma.notification.findUniqueOrThrow({ where: { id: target.id } });
    assert.equal(pending.delayedEmailStatus, "PENDING");
    assert.equal(pending.delayedEmailLastError, "provider_unavailable");
    assert.equal(pending.delayedEmailSentAt, null);
    assert.ok(pending.delayedEmailAvailableAt > new Date());
    assert.deepEqual(await claimReminders(randomUUID()), []);
    await prisma.notification.update({ where: { id: target.id }, data: { delayedEmailAvailableAt: new Date(0) } });
    assert.equal((await deliverReminders(async email => {
        keys.push(email.idempotencyKey);
        return { success: true, simulated: false };
    })).sent, 1);
    assert.deepEqual(keys, Array(2).fill(`unread-notification/${target.id}`));

    const rejected = await seedNotification();
    assert.equal((await deliverReminders(async () => ({ success: false, retryable: false, code: "provider_rejected" }))).failed, 1);
    assert.equal((await prisma.notification.findUniqueOrThrow({ where: { id: rejected.id } })).delayedEmailStatus, "FAILED");
});

test("an abandoned claim can be recovered and an exhausted provider window stops future delivery", { skip }, async () => {
    const target = await seedNotification();
    const abandoned = randomUUID();
    assert.deepEqual(await claimReminders(abandoned), [{ id: target.id }]);
    assert.deepEqual(await claimReminders(randomUUID()), []);
    await prisma.notification.update({ where: { id: target.id }, data: { delayedEmailAvailableAt: new Date(0) } });
    assert.equal((await deliverReminders(async () => ({ success: true, simulated: false }))).sent, 1);
    assert.equal((await prisma.notification.findUniqueOrThrow({ where: { id: target.id } })).delayedEmailAttempts, 2);

    const expired = await seedNotification({
        delayedEmailStatus: "PROCESSING",
        delayedEmailFirstAttemptAt: new Date(Date.now() - 24 * 3600_000),
        delayedEmailAvailableAt: new Date(0),
        delayedEmailAttempts: 1,
    });
    const count = await deliverReminders(async () => assert.fail("Expired keys must never be sent again automatically."));
    assert.equal(count.failed, 1);
    assert.equal((await prisma.notification.findUniqueOrThrow({ where: { id: expired.id } })).delayedEmailStatus, "FAILED");
});

test("notification actions and scheduler responses preserve user privacy", { skip }, async t => {
    const own = await seedNotification();
    const other = await seedNotification();
    signedInUser = own.userId;
    const { getNotifications, markNotificationAsRead } = await import("../src/actions/notifications.ts");
    assert.deepEqual((await getNotifications()).map(row => row.id), [own.id]);
    await assert.rejects(markNotificationAsRead(other.id), /Notification not found/);
    assert.equal((await prisma.notification.findUniqueOrThrow({ where: { id: other.id } })).isRead, false);

    t.mock.method(globalThis, "fetch", async () => Response.json({ id: "synthetic-provider-message" }));
    const { GET } = await import("../src/app/api/cron/send-delayed-emails/route.ts");
    const response = await GET(new Request("https://app.example.com/api/cron/send-delayed-emails", {
        headers: { authorization: "Bearer test-only-cron-credential" },
    }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { sent: 2, retried: 0, failed: 0, skipped: 0 });
});

test("contact validation, escaping, and durable throttling work through the action", { skip }, async t => {
    const email = `${randomUUID()}@example.com`;
    const accepted = [];
    t.mock.method(globalThis, "fetch", async (_url, options) => {
        accepted.push(JSON.parse(options.body));
        return Response.json({ id: "synthetic-contact-message" });
    });
    const { submitContactForm } = await import("../src/actions/contact-action.ts");
    assert.equal((await submitContactForm({ name: "First\nLast", email, message: "Hello" })).success, false);
    const runs = await Promise.all(Array.from({ length: 4 }, () =>
        submitContactForm({ name: "R&D <Team>", email, message: "Coaching & workshops" })
    ));
    assert.equal(runs.filter(result => result.success).length, 3);
    assert.equal(accepted.length, 3);
    assert.match(accepted[0].html, /R&amp;D &lt;Team&gt;/);
    assert.match(accepted[0].html, /Coaching &amp; workshops/);
    assert.equal(accepted[0].subject, "New Contact Form Submission from R&D <Team>");
});

test("competing accepts and simultaneous completions preserve a single valid swap", { skip }, async t => {
    t.mock.method(globalThis, "fetch", async () => Response.json({ id: "synthetic-swap-message" }));
    const members = await Promise.all(Array.from({ length: 3 }, () =>
        prisma.user.create({ data: { email: `${randomUUID()}@example.com` } })
    ));
    const [owner, applicantA, applicantB] = members;
    const proposal = await prisma.proposal.create({ data: {
        title: "Learn testing", description: "Practice automated tests", modality: "REMOTE", ownerId: owner.id,
    } });
    const requests = await Promise.all([applicantA, applicantB].map(user => prisma.application.create({
        data: { applicantId: user.id, proposalId: proposal.id, pitchMessage: "I'd like to join." },
    })));
    signedInUser = owner.id;
    const { createSwapFromApplication, updateSwapProgress, cancelSwap } = await import("../src/actions/swaps.ts");
    const attempts = await Promise.allSettled(requests.map(row => createSwapFromApplication(row.id)));
    assert.equal(attempts.filter(attempt => attempt.status === "fulfilled").length, 1);
    const swaps = await prisma.swap.findMany({ where: { proposalId: proposal.id } });
    assert.equal(swaps.length, 1);
    const swap = swaps[0];

    signedInUser = swap.teacherId;
    const teacher = updateSwapProgress(swap.id);
    signedInUser = swap.studentId;
    const student = updateSwapProgress(swap.id);
    await Promise.all([teacher, student]);
    assert.equal((await prisma.swap.findUniqueOrThrow({ where: { id: swap.id } })).status, "COMPLETED");
    assert.equal((await prisma.proposal.findUniqueOrThrow({ where: { id: proposal.id } })).status, "CLOSED");
    await assert.rejects(cancelSwap(swap.id), /no longer active/);

    const { createReview } = await import("../src/actions/reviews.ts");
    const reviews = await Promise.allSettled([
        createReview({ swapId: swap.id, rating: 5 }),
        createReview({ swapId: swap.id, rating: 5 }),
    ]);
    assert.equal(reviews.filter(result => result.status === "fulfilled").length, 1);
    assert.equal(await prisma.review.count({ where: { swapId: swap.id } }), 1);

    signedInUser = owner.id;
    const { deleteProposal } = await import("../src/actions/proposal-actions.ts");
    assert.equal((await deleteProposal(proposal.id)).success, false);
    assert.equal(await prisma.swap.count({ where: { proposalId: proposal.id } }), 1);
});
