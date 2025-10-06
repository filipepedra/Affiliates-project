-- AlterTable
ALTER TABLE "public"."UnifiedTransactions" ADD COLUMN     "isBillPayment" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "UnifiedTransactions_isBillPayment_idx" ON "public"."UnifiedTransactions"("isBillPayment");
