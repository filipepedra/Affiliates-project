CREATE TABLE "NotificationPreference" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "notificationKind" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "NotificationPreference_userId_notificationKind_key"
  ON "NotificationPreference"("userId", "notificationKind");

CREATE INDEX "NotificationPreference_userId_idx"
  ON "NotificationPreference"("userId");

CREATE INDEX "NotificationPreference_notificationKind_idx"
  ON "NotificationPreference"("notificationKind");

ALTER TABLE "NotificationPreference"
ADD CONSTRAINT "NotificationPreference_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "NotificationPreference" (
  "id",
  "userId",
  "notificationKind",
  "enabled",
  "createdAt",
  "updatedAt"
)
SELECT
  'pref_weekly_digest_' || "id",
  "id",
  'weekly_digest',
  "whatsappOptIn",
  NOW(),
  NOW()
FROM "User";
