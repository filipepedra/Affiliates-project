-- Improve split-settlement window and rate-limit query performance.
CREATE INDEX "SplitSettlement_groupId_createdAt_idx"
ON "SplitSettlement"("groupId", "createdAt" DESC);

CREATE INDEX "SplitSettlement_createdByUserId_groupId_createdAt_idx"
ON "SplitSettlement"("createdByUserId", "groupId", "createdAt" DESC);
