-- DropIndex
DROP INDEX "public"."SyncJob_dedupeKey_key";

-- CreateIndex
CREATE INDEX "SyncJob_dedupeKey_idx" ON "SyncJob"("dedupeKey");

-- Create partial unique index only for active jobs (PENDING/RUNNING)
CREATE UNIQUE INDEX "SyncJob_dedupeKey_active_idx"
ON "SyncJob"("dedupeKey")
WHERE status IN ('PENDING','RUNNING');

-- RenameIndex
ALTER INDEX "TransactionCategory_unique_txn_source_credit_partie_key" RENAME TO "TransactionCategory_transactionName_sourceType_creditDebitT_key";
