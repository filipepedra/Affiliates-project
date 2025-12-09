-- Rename SyncTrigger value from MANUAL to CLIENT and update default.

ALTER TYPE "SyncTrigger" RENAME VALUE 'MANUAL' TO 'CLIENT';

ALTER TABLE "SyncJob" ALTER COLUMN "trigger" SET DEFAULT 'CLIENT';
