-- AlterTable
ALTER TABLE "public"."UnifiedTransactions" ADD COLUMN     "sameHolder" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "UnifiedTransactions_sameHolder_idx" ON "public"."UnifiedTransactions"("sameHolder");
