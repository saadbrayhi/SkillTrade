import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { prisma } from "@/lib/prisma";

const policies = {
    contact: { maxGlobal: 30, maxSender: 3, maxAddress: 5, minutes: 60 },
    chat: { maxGlobal: 300, maxSender: 0, maxAddress: 20, minutes: 10 },
    images: { maxGlobal: 300, maxSender: 30, maxAddress: 60, minutes: 10 },
};

class RateLimitExceeded extends Error {}

export async function allowPublicRequest(
    scope: keyof typeof policies,
    requestHeaders: Pick<Headers, "get">,
    sender?: string,
): Promise<boolean> {
    const policy = policies[scope];
    const secret = process.env.RATE_LIMIT_SECRET;
    if (process.env.NODE_ENV === "production" && (!secret || secret.length < 32)) {
        throw new Error("Public request protection is unavailable.");
    }

    const hash = (value: string) => createHmac("sha256", secret ?? "local-development")
        .update(scope).update(":").update(value).digest("hex");
    const limits: [string, number][] = [[`${scope}:global`, policy.maxGlobal]];
    if (sender) limits.push([`${scope}:sender:${hash(sender.toLowerCase())}`, policy.maxSender]);

    // Vercel sets this header at ingress. Other deployments use the global and sender limits.
    const address = process.env.VERCEL === "1" ? requestHeaders.get("x-vercel-forwarded-for")?.trim() : undefined;
    if (address && isIP(address)) limits.push([`${scope}:address:${hash(address)}`, policy.maxAddress]);

    try {
        await prisma.$transaction(async tx => {
            let freshWindow = false;
            for (const [key, max] of limits) {
                const now = new Date();
                const expiresAt = new Date(now.getTime() + policy.minutes * 60_000);
                const result = await tx.$queryRaw<{ count: number }[]>`
                    INSERT INTO "RequestRateLimit" ("key", "count", "expiresAt")
                    VALUES (${key}, 1, ${expiresAt})
                    ON CONFLICT ("key") DO UPDATE
                    SET "count" = CASE WHEN "RequestRateLimit"."expiresAt" <= ${now}
                        THEN 1 ELSE "RequestRateLimit"."count" + 1 END,
                        "expiresAt" = CASE WHEN "RequestRateLimit"."expiresAt" <= ${now}
                        THEN EXCLUDED."expiresAt" ELSE "RequestRateLimit"."expiresAt" END
                    WHERE "RequestRateLimit"."expiresAt" <= ${now} OR "RequestRateLimit"."count" < ${max}
                    RETURNING "count"
                `;
                if (result.length === 0) throw new RateLimitExceeded();
                if (key === `${scope}:global`) freshWindow = result[0].count === 1;
            }

            // The first request in a fresh global window clears expired, hashed identifiers.
            // Retain a full window to avoid cycling a bucket while another request updates it.
            if (freshWindow) await tx.requestRateLimit.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 3600_000) } } });
        });
        return true;
    } catch (error) {
        if (error instanceof RateLimitExceeded) return false;
        throw error;
    }
}
