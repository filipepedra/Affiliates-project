-- AlterTable
ALTER TABLE "public"."UnifiedTransactions" ADD COLUMN     "isInvestment" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "UnifiedTransactions_isInvestment_idx" ON "public"."UnifiedTransactions"("isInvestment");
