-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('WHATSAPP');

-- CreateEnum
CREATE TYPE "NotificationRunStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELED');

-- CreateEnum
CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('PENDING', 'QUEUED', 'SENT', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "NotificationRun" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "NotificationRunStatus" NOT NULL DEFAULT 'PENDING',
    "triggerSource" TEXT NOT NULL,
    "notificationType" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "meta" JSONB NOT NULL DEFAULT '{}',
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationDelivery" (
    "id" TEXT NOT NULL,
    "notificationRunId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "status" "NotificationDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "dedupeKey" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "destination" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "providerMessageId" TEXT,
    "error" TEXT,
    "meta" JSONB NOT NULL DEFAULT '{}',
    "queuedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NotificationRun_dedupeKey_key" ON "NotificationRun"("dedupeKey");

-- CreateIndex
CREATE INDEX "NotificationRun_userId_idx" ON "NotificationRun"("userId");

-- CreateIndex
CREATE INDEX "NotificationRun_status_idx" ON "NotificationRun"("status");

-- CreateIndex
CREATE INDEX "NotificationRun_createdAt_idx" ON "NotificationRun"("createdAt");

-- CreateIndex
CREATE INDEX "NotificationRun_userId_status_idx" ON "NotificationRun"("userId", "status");

-- CreateIndex
CREATE INDEX "NotificationRun_userId_createdAt_idx" ON "NotificationRun"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "NotificationRun_status_updatedAt_idx" ON "NotificationRun"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "NotificationRun_userId_notificationType_periodKey_idx" ON "NotificationRun"("userId", "notificationType", "periodKey");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationDelivery_dedupeKey_key" ON "NotificationDelivery"("dedupeKey");

-- CreateIndex
CREATE INDEX "NotificationDelivery_notificationRunId_idx" ON "NotificationDelivery"("notificationRunId");

-- CreateIndex
CREATE INDEX "NotificationDelivery_userId_idx" ON "NotificationDelivery"("userId");

-- CreateIndex
CREATE INDEX "NotificationDelivery_status_idx" ON "NotificationDelivery"("status");

-- CreateIndex
CREATE INDEX "NotificationDelivery_createdAt_idx" ON "NotificationDelivery"("createdAt");

-- CreateIndex
CREATE INDEX "NotificationDelivery_userId_status_idx" ON "NotificationDelivery"("userId", "status");

-- CreateIndex
CREATE INDEX "NotificationDelivery_userId_channel_createdAt_idx" ON "NotificationDelivery"("userId", "channel", "createdAt");

-- CreateIndex
CREATE INDEX "NotificationDelivery_channel_status_createdAt_idx" ON "NotificationDelivery"("channel", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationDelivery_notificationRunId_channel_key" ON "NotificationDelivery"("notificationRunId", "channel");

-- AddForeignKey
ALTER TABLE "NotificationRun" ADD CONSTRAINT "NotificationRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_notificationRunId_fkey" FOREIGN KEY ("notificationRunId") REFERENCES "NotificationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
