-- AlterTable
ALTER TABLE "public"."UnifiedTransactions" ADD COLUMN     "category" TEXT;

-- CreateTable
CREATE TABLE "public"."TransactionCategory" (
    "id" TEXT NOT NULL,
    "transactionName" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TransactionCategory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TransactionCategory_transactionName_key" ON "public"."TransactionCategory"("transactionName");

-- CreateIndex
CREATE INDEX "TransactionCategory_transactionName_idx" ON "public"."TransactionCategory"("transactionName");

-- CreateIndex
CREATE INDEX "UnifiedTransactions_category_idx" ON "public"."UnifiedTransactions"("category");
