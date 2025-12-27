-- Update existing MANUAL rows and default, but keep MANUAL in the enum for now.
UPDATE "SyncJob"
SET "trigger" = 'CLIENT'
WHERE "trigger"::text = 'MANUAL';

ALTER TABLE "SyncJob" ALTER COLUMN "trigger" SET DEFAULT 'CLIENT';
