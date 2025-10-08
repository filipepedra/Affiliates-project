-- AlterTable: Add sourceType column with default value
ALTER TABLE "TransactionCategory" ADD COLUMN "sourceType" TEXT NOT NULL DEFAULT 'account';

-- Update existing records: Set sourceType based on transactionName patterns
-- For now, all existing entries will be marked as 'account' (the default)
-- In the future, you can run a script to properly categorize existing entries

-- DropIndex: Remove old unique constraint
DROP INDEX "TransactionCategory_transactionName_key";

-- CreateIndex: Add new composite unique constraint
CREATE UNIQUE INDEX "TransactionCategory_transactionName_sourceType_key" ON "TransactionCategory"("transactionName", "sourceType");

-- CreateIndex: Add index on sourceType
CREATE INDEX "TransactionCategory_sourceType_idx" ON "TransactionCategory"("sourceType");

