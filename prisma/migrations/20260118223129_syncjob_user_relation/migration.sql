-- CreateIndex
CREATE INDEX "UnifiedTransactions_userId_creditDebitType_transactionDate_idx" ON "UnifiedTransactions"("userId", "creditDebitType", "transactionDate");

-- CreateIndex
CREATE INDEX "UnifiedTransactions_userId_transactionDateTime_idx" ON "UnifiedTransactions"("userId", "transactionDateTime");

-- AddForeignKey
ALTER TABLE "SyncJob" ADD CONSTRAINT "SyncJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
