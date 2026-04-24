-- Add index to accelerate webhook status/context lookups by provider message id.
CREATE INDEX "NotificationDelivery_providerMessageId_idx"
ON "NotificationDelivery"("providerMessageId");
