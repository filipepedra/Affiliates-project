-- AlterTable: Add creditDebitType column with default value
ALTER TABLE "TransactionCategory" ADD COLUMN "creditDebitType" TEXT NOT NULL DEFAULT 'DEBITO';

-- Update existing records: Set creditDebitType based on sourceType
-- For account transactions, keep DEBITO as default
-- For credit_card transactions, also keep DEBITO as default (most common)
-- Users can re-run sync to properly categorize with correct credit/debit types

-- DropIndex: Remove old composite unique constraint
DROP INDEX "TransactionCategory_transactionName_sourceType_key";

-- CreateIndex: Add new composite unique constraint with creditDebitType
CREATE UNIQUE INDEX "TransactionCategory_transactionName_sourceType_creditDebitTyp_key" ON "TransactionCategory"("transactionName", "sourceType", "creditDebitType");

-- CreateIndex: Add index on creditDebitType
CREATE INDEX "TransactionCategory_creditDebitType_idx" ON "TransactionCategory"("creditDebitType");

