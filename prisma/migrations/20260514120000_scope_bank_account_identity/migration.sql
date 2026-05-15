-- Scope bank-account identity to Consent.brandId + external Account.accountId.
-- The migration is deploy-blocking when existing account-linked consents cannot be
-- mapped unambiguously to a brand-scoped account owner.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "UserAccountAccess" uaa
    INNER JOIN "Consent" c ON c."consentId" = uaa."consentId"
    WHERE c."brandId" IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot scope bank accounts: account-linked consent with missing brandId exists';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "UserAccountAccess" uaa
    INNER JOIN "Consent" c ON c."consentId" = uaa."consentId"
    GROUP BY uaa."accountId"
    HAVING COUNT(DISTINCT c."brandId") > 1
  ) THEN
    RAISE EXCEPTION 'Cannot scope bank accounts: existing external accountId maps to multiple brandIds';
  END IF;
END $$;

ALTER TABLE "Account" ADD COLUMN "brandId" TEXT;
ALTER TABLE "UserAccountAccess" ADD COLUMN "accountDbId" TEXT;
ALTER TABLE "Transaction" ADD COLUMN "accountDbId" TEXT;
ALTER TABLE "UnifiedTransactions" ADD COLUMN "accountDbId" TEXT;

UPDATE "Account" account
SET "brandId" = brand_scope."brandId"
FROM (
  SELECT uaa."accountId", MAX(c."brandId") AS "brandId"
  FROM "UserAccountAccess" uaa
  INNER JOIN "Consent" c ON c."consentId" = uaa."consentId"
  GROUP BY uaa."accountId"
) brand_scope
WHERE account."accountId" = brand_scope."accountId";

-- Preserve legacy Account rows that no longer have user access links by isolating
-- them in a synthetic brand scope. They are not visible through UserAccountAccess,
-- but keeping them avoids destructive preview/production migrations and lets any
-- linked historical Transaction rows continue to point at their original account.
UPDATE "Account" account
SET "brandId" = 'legacy-orphan:' || account."id"
WHERE account."brandId" IS NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "UserAccountAccess" uaa
    WHERE uaa."accountId" = account."accountId"
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Account" WHERE "brandId" IS NULL) THEN
    RAISE EXCEPTION 'Cannot scope bank accounts: Account.brandId backfill left null rows';
  END IF;
END $$;

UPDATE "UserAccountAccess" uaa
SET "accountDbId" = account."id"
FROM "Account" account
WHERE uaa."accountId" = account."accountId";

UPDATE "Transaction" transaction
SET "accountDbId" = account."id"
FROM "Account" account
WHERE transaction."accountId" = account."accountId";

UPDATE "UnifiedTransactions" unified
SET "accountDbId" = account."id"
FROM "Account" account
WHERE unified."sourceType" = 'account'
  AND unified."accountId" = account."accountId";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "UserAccountAccess" WHERE "accountDbId" IS NULL) THEN
    RAISE EXCEPTION 'Cannot scope bank accounts: UserAccountAccess.accountDbId backfill left null rows';
  END IF;

  IF EXISTS (SELECT 1 FROM "Transaction" WHERE "accountDbId" IS NULL) THEN
    RAISE EXCEPTION 'Cannot scope bank accounts: Transaction.accountDbId backfill left null rows';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "UnifiedTransactions"
    WHERE "sourceType" = 'account'
      AND "accountDbId" IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot scope bank accounts: UnifiedTransactions.accountDbId backfill left account rows null';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "UnifiedTransactions"
    WHERE "sourceType" = 'manual'
    GROUP BY "userId", "sourceType", "transactionId"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot scope bank accounts: duplicate manual UnifiedTransactions rows exist';
  END IF;
END $$;

ALTER TABLE "Account" ALTER COLUMN "brandId" SET NOT NULL;
ALTER TABLE "UserAccountAccess" ALTER COLUMN "accountDbId" SET NOT NULL;
ALTER TABLE "Transaction" ALTER COLUMN "accountDbId" SET NOT NULL;

ALTER TABLE "Transaction" DROP CONSTRAINT IF EXISTS "Transaction_accountId_fkey";
ALTER TABLE "UserAccountAccess" DROP CONSTRAINT IF EXISTS "UserAccountAccess_accountId_fkey";

DROP INDEX IF EXISTS "Account_accountId_key";
DROP INDEX IF EXISTS "Transaction_transactionId_key";
DROP INDEX IF EXISTS "Transaction_accountId_providerDedupeKey_key";
DROP INDEX IF EXISTS "Transaction_account_alias_candidates_idx";
DROP INDEX IF EXISTS "Transaction_accountId_transactionId_idx";
DROP INDEX IF EXISTS "UserAccountAccess_userId_accountId_key";

CREATE UNIQUE INDEX "Account_brandId_accountId_key" ON "Account"("brandId", "accountId");
CREATE INDEX "Account_accountId_idx" ON "Account"("accountId");

CREATE UNIQUE INDEX "Transaction_accountDbId_transactionId_key" ON "Transaction"("accountDbId", "transactionId");
CREATE UNIQUE INDEX "Transaction_accountDbId_providerDedupeKey_key" ON "Transaction"("accountDbId", "providerDedupeKey");
CREATE INDEX "Transaction_account_alias_candidates_idx" ON "Transaction"("accountDbId", "transactionDateTime", "completedAuthorisedPaymentType");
CREATE INDEX "Transaction_accountDbId_transactionId_idx" ON "Transaction"("accountDbId", "transactionId");
CREATE INDEX "Transaction_accountId_idx" ON "Transaction"("accountId");

CREATE UNIQUE INDEX "UserAccountAccess_userId_accountDbId_key" ON "UserAccountAccess"("userId", "accountDbId");
CREATE INDEX "UserAccountAccess_accountDbId_idx" ON "UserAccountAccess"("accountDbId");

CREATE UNIQUE INDEX "UnifiedTransactions_userId_sourceType_accountDbId_transactionId_key" ON "UnifiedTransactions"("userId", "sourceType", "accountDbId", "transactionId");
CREATE UNIQUE INDEX "UnifiedTransactions_manual_source_identity_key" ON "UnifiedTransactions"("userId", "sourceType", "transactionId") WHERE "sourceType" = 'manual';
CREATE UNIQUE INDEX "UnifiedTransactions_non_account_source_identity_key" ON "UnifiedTransactions"("userId", "sourceType", "accountId", "transactionId") WHERE "sourceType" <> 'account' AND "sourceType" <> 'manual';
CREATE INDEX "UnifiedTransactions_accountDbId_idx" ON "UnifiedTransactions"("accountDbId");
DROP INDEX IF EXISTS "UnifiedTransactions_userId_sourceType_transactionId_key";

ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_accountDbId_fkey" FOREIGN KEY ("accountDbId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "UserAccountAccess" ADD CONSTRAINT "UserAccountAccess_accountDbId_fkey" FOREIGN KEY ("accountDbId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UnifiedTransactions" ADD CONSTRAINT "UnifiedTransactions_accountDbId_fkey" FOREIGN KEY ("accountDbId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;
