-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "delayedEmailSentAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Notification_isRead_delayedEmailSentAt_createdAt_idx" ON "Notification"("isRead", "delayedEmailSentAt", "createdAt");
