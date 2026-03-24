-- CreateIndex
CREATE INDEX IF NOT EXISTS "NotificationDelivery_notificationRunId_status_idx"
ON "NotificationDelivery"("notificationRunId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NotificationRun_notificationType_createdAt_idx"
ON "NotificationRun"("notificationType", "createdAt");
