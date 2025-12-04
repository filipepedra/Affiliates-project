-- Add partieCnpjCpf to TransactionCategory and adjust uniqueness to include it
ALTER TABLE "TransactionCategory"
  ADD COLUMN "partieCnpjCpf" TEXT NOT NULL DEFAULT '';

-- Replace previous unique index (3-column) with 4-column version that includes partieCnpjCpf
DROP INDEX IF EXISTS "TransactionCategory_transactionName_sourceType_creditDebitTyp_key";
DROP INDEX IF EXISTS "TransactionCategory_transactionName_sourceType_creditDebitT_key";
CREATE UNIQUE INDEX "TransactionCategory_transactionName_sourceType_creditDebitType_partieCnpjCpf_key"
  ON "TransactionCategory" ("transactionName", "sourceType", "creditDebitType", "partieCnpjCpf");

-- Helpful lookup index for partieCnpjCpf
CREATE INDEX IF NOT EXISTS "TransactionCategory_partieCnpjCpf_idx"
  ON "TransactionCategory" ("partieCnpjCpf");
