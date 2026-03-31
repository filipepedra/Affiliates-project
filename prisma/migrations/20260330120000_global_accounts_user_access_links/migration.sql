-- CreateTable
CREATE TABLE "UserAccountAccess" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "consentId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserAccountAccess_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserAccountAccess_userId_accountId_key" ON "UserAccountAccess"("userId", "accountId");

-- CreateIndex
CREATE INDEX "UserAccountAccess_accountId_idx" ON "UserAccountAccess"("accountId");

-- CreateIndex
CREATE INDEX "UserAccountAccess_consentId_idx" ON "UserAccountAccess"("consentId");

-- CreateIndex
CREATE INDEX "UserAccountAccess_userId_idx" ON "UserAccountAccess"("userId");

-- Backfill user/account access links from legacy account ownership
INSERT INTO "UserAccountAccess" ("id", "userId", "accountId", "consentId", "createdAt", "updatedAt")
SELECT
  concat('uaa_', md5(random()::text || clock_timestamp()::text || "accountId" || "userId")),
  "userId",
  "accountId",
  "consentId",
  COALESCE("createdAt", CURRENT_TIMESTAMP),
  CURRENT_TIMESTAMP
FROM "Account"
ON CONFLICT ("userId", "accountId")
DO UPDATE SET
  "consentId" = EXCLUDED."consentId",
  "updatedAt" = CURRENT_TIMESTAMP;

-- Drop legacy transaction ownership
DROP INDEX IF EXISTS "Transaction_userId_transactionDateTime_idx";
ALTER TABLE "Transaction" DROP CONSTRAINT IF EXISTS "Transaction_userId_fkey";
ALTER TABLE "Transaction" DROP COLUMN IF EXISTS "userId";

-- Drop legacy account ownership columns
DROP INDEX IF EXISTS "Account_userId_idx";
DROP INDEX IF EXISTS "Account_userId_accountId_key";
ALTER TABLE "Account" DROP CONSTRAINT IF EXISTS "Account_userId_fkey";
ALTER TABLE "Account" DROP CONSTRAINT IF EXISTS "Account_consentId_fkey";
ALTER TABLE "Account" DROP COLUMN IF EXISTS "userId";
ALTER TABLE "Account" DROP COLUMN IF EXISTS "consentId";

-- Remove any pre-existing duplicates before adding the unique index.
WITH ranked_duplicates AS (
    SELECT
        ctid,
        ROW_NUMBER() OVER (
            PARTITION BY "userId", "sourceType", "transactionId"
            ORDER BY "transactionDateTime" DESC, ctid DESC
        ) AS row_num
    FROM "UnifiedTransactions"
)
DELETE FROM "UnifiedTransactions"
WHERE ctid IN (
    SELECT ctid
    FROM ranked_duplicates
    WHERE row_num > 1
);

-- CreateIndex
CREATE UNIQUE INDEX "UnifiedTransactions_userId_sourceType_transactionId_key" ON "UnifiedTransactions"("userId", "sourceType", "transactionId");

-- AddForeignKey
ALTER TABLE "UserAccountAccess" ADD CONSTRAINT "UserAccountAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserAccountAccess" ADD CONSTRAINT "UserAccountAccess_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("accountId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserAccountAccess" ADD CONSTRAINT "UserAccountAccess_consentId_fkey" FOREIGN KEY ("consentId") REFERENCES "Consent"("consentId") ON DELETE CASCADE ON UPDATE CASCADE;
