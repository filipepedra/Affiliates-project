-- CreateEnum
CREATE TYPE "NotificationContactSource" AS ENUM ('CLERK', 'USER_INPUT');

-- CreateEnum
CREATE TYPE "NotificationConsentEventType" AS ENUM ('OPT_IN', 'OPT_OUT');

-- AlterTable
ALTER TABLE "User"
ADD COLUMN "phone" TEXT,
ADD COLUMN "phoneSource" "NotificationContactSource",
ADD COLUMN "whatsappOptIn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "whatsappOptInAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "NotificationConsentEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "eventType" "NotificationConsentEventType" NOT NULL,
    "source" "NotificationContactSource" NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationConsentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

-- AddForeignKey
ALTER TABLE "NotificationConsentEvent"
ADD CONSTRAINT "NotificationConsentEvent_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
