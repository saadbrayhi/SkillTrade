BEGIN;

CREATE TYPE "DelayedEmailStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'FAILED');

ALTER TABLE "Notification"
    ADD COLUMN "delayedEmailStatus" "DelayedEmailStatus" NOT NULL DEFAULT 'PENDING',
    ADD COLUMN "delayedEmailAttempts" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "delayedEmailFirstAttemptAt" TIMESTAMP(3),
    ADD COLUMN "delayedEmailAvailableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "delayedEmailClaimToken" TEXT,
    ADD COLUMN "delayedEmailLastError" TEXT;

UPDATE "Notification"
SET "delayedEmailStatus" = 'SENT'
WHERE "delayedEmailSentAt" IS NOT NULL;

CREATE INDEX "Notification_reminder_queue_idx"
ON "Notification"("delayedEmailStatus", "isRead", "delayedEmailAvailableAt", "createdAt");

CREATE TABLE "RequestRateLimit" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RequestRateLimit_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "RequestRateLimit_expiresAt_idx" ON "RequestRateLimit"("expiresAt");

COMMIT;
