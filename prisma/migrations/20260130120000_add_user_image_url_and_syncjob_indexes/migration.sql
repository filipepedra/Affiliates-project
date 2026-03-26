-- Add imageUrl to User
ALTER TABLE "User" ADD COLUMN "imageUrl" TEXT;

-- Add missing SyncJob indexes
CREATE INDEX "SyncJob_dedupeKey_status_idx" ON "SyncJob"("dedupeKey", "status");
CREATE INDEX "SyncJob_status_updatedAt_idx" ON "SyncJob"("status", "updatedAt");
CREATE INDEX "SyncJob_userId_status_idx" ON "SyncJob"("userId", "status");
CREATE INDEX "SyncJob_userId_trigger_createdAt_idx" ON "SyncJob"("userId", "trigger", "createdAt");
