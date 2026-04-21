DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type
    WHERE typname = 'NotificationInteractionReceiptStatus'
  ) THEN
    CREATE TYPE "NotificationInteractionReceiptStatus" AS ENUM (
      'PENDING',
      'PROCESSING',
      'SENT',
      'FAILED',
      'IGNORED'
    );
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "NotificationInteractionReceipt" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "notificationRunId" TEXT NOT NULL,
    "notificationDeliveryId" TEXT NOT NULL,
    "sourceMessageId" TEXT NOT NULL,
    "replyMessageId" TEXT,
    "periodKey" TEXT NOT NULL,
    "actionKey" TEXT NOT NULL,
    "status" "NotificationInteractionReceiptStatus" NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "meta" JSONB NOT NULL DEFAULT '{}',
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationInteractionReceipt_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  -- Legacy schema path: upgrade existing receipt tables to the new shape.
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'NotificationInteractionReceipt'
      AND column_name = 'provider'
  ) THEN
    ALTER TABLE "NotificationInteractionReceipt"
      ADD COLUMN IF NOT EXISTS "notificationRunId" TEXT,
      ADD COLUMN IF NOT EXISTS "notificationDeliveryId" TEXT,
      ADD COLUMN IF NOT EXISTS "sourceMessageId" TEXT,
      ADD COLUMN IF NOT EXISTS "replyMessageId" TEXT,
      ADD COLUMN IF NOT EXISTS "status" "NotificationInteractionReceiptStatus" NOT NULL DEFAULT 'PENDING',
      ADD COLUMN IF NOT EXISTS "error" TEXT,
      ADD COLUMN IF NOT EXISTS "meta" JSONB NOT NULL DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS "processedAt" TIMESTAMP(3),
      ADD COLUMN IF NOT EXISTS "sentAt" TIMESTAMP(3),
      ADD COLUMN IF NOT EXISTS "failedAt" TIMESTAMP(3);

    ALTER TABLE "NotificationInteractionReceipt"
      ALTER COLUMN "notificationRunId" SET NOT NULL,
      ALTER COLUMN "notificationDeliveryId" SET NOT NULL,
      ALTER COLUMN "sourceMessageId" SET NOT NULL;
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS "NotificationInteractionReceipt_sourceMessageId_key" ON "NotificationInteractionReceipt"("sourceMessageId");
CREATE UNIQUE INDEX IF NOT EXISTS "NotificationInteractionReceipt_userId_periodKey_actionKey_key" ON "NotificationInteractionReceipt"("userId", "periodKey", "actionKey");
CREATE INDEX IF NOT EXISTS "NotificationInteractionReceipt_notificationRunId_idx" ON "NotificationInteractionReceipt"("notificationRunId");
CREATE INDEX IF NOT EXISTS "NotificationInteractionReceipt_notificationDeliveryId_idx" ON "NotificationInteractionReceipt"("notificationDeliveryId");
CREATE INDEX IF NOT EXISTS "NotificationInteractionReceipt_status_createdAt_idx" ON "NotificationInteractionReceipt"("status", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'NotificationInteractionReceipt_userId_fkey'
  ) THEN
    ALTER TABLE "NotificationInteractionReceipt"
    ADD CONSTRAINT "NotificationInteractionReceipt_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'NotificationInteractionReceipt_notificationRunId_fkey'
  ) THEN
    ALTER TABLE "NotificationInteractionReceipt"
    ADD CONSTRAINT "NotificationInteractionReceipt_notificationRunId_fkey"
    FOREIGN KEY ("notificationRunId") REFERENCES "NotificationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'NotificationInteractionReceipt_notificationDeliveryId_fkey'
  ) THEN
    ALTER TABLE "NotificationInteractionReceipt"
    ADD CONSTRAINT "NotificationInteractionReceipt_notificationDeliveryId_fkey"
    FOREIGN KEY ("notificationDeliveryId") REFERENCES "NotificationDelivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;
