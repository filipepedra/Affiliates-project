-- Improve summary/list split queries that filter by group and soft-delete state
CREATE INDEX "TransactionSplit_groupId_voidedAt_idx"
ON "TransactionSplit"("groupId", "voidedAt");
