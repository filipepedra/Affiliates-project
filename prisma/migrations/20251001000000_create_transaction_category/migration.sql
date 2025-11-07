-- CreateTable (idempotent: only creates if table doesn't exist)
CREATE TABLE IF NOT EXISTS "TransactionCategory" (
    "id" TEXT NOT NULL,
    "transactionName" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TransactionCategory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex (idempotent: only creates if index doesn't exist)
-- This unique index will be replaced by a composite unique index in subsequent migrations
-- when sourceType and creditDebitType columns are added
CREATE UNIQUE INDEX IF NOT EXISTS "TransactionCategory_transactionName_key" ON "TransactionCategory"("transactionName");

