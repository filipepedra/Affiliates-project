-- Drop orphan columns left by the superseded April 19 migration.
-- The Prisma model no longer declares "provider" or "providerRef",
-- but any DB that ran the April 19 migration has them as NOT NULL / nullable.
-- Dropping them removes the P2011 constraint violation on INSERT.
ALTER TABLE "NotificationInteractionReceipt" DROP COLUMN IF EXISTS "provider";
ALTER TABLE "NotificationInteractionReceipt" DROP COLUMN IF EXISTS "providerRef";
