-- Drop the old unique constraint so voided splits can be recreated
DROP INDEX "TransactionSplit_unifiedTransactionId_key";

-- Enforce uniqueness only for active splits
CREATE UNIQUE INDEX "TransactionSplit_unifiedTransactionId_active_key"
ON "TransactionSplit"("unifiedTransactionId")
WHERE "voidedAt" IS NULL;
