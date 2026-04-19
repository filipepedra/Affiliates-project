CREATE TABLE "NotificationInteractionReceipt" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "periodKey" TEXT NOT NULL,
  "actionKey" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "providerRef" TEXT,
  "receivedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "NotificationInteractionReceipt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "NotificationInteractionReceipt_userId_periodKey_actionKey_key"
  ON "NotificationInteractionReceipt"("userId", "periodKey", "actionKey");

CREATE INDEX "NotificationInteractionReceipt_userId_periodKey_idx"
  ON "NotificationInteractionReceipt"("userId", "periodKey");
