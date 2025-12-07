-- Remove outdated defaults and ensure indexes match the production database
ALTER TABLE "TransactionCategory" ALTER COLUMN "sourceType" DROP DEFAULT;
ALTER TABLE "TransactionCategory" ALTER COLUMN "creditDebitType" DROP DEFAULT;

DROP INDEX IF EXISTS "TransactionCategory_transactionName_sourceType_creditDebitTyp_k";

CREATE UNIQUE INDEX IF NOT EXISTS "TransactionCategory_transactionName_sourceType_creditDebitT_key"
  ON "TransactionCategory" ("transactionName", "sourceType", "creditDebitType");

CREATE INDEX IF NOT EXISTS "TransactionCategory_transactionName_idx"
  ON "TransactionCategory" ("transactionName");
