-- Improve the statement-mode hot path used by /cartoes and /admin/financas.
CREATE INDEX "UnifiedTransactions_userId_sourceType_accountId_transactionDate_id_idx"
ON "UnifiedTransactions"("userId", "sourceType", "accountId", "transactionDate" DESC, "id" DESC);
