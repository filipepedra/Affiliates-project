CREATE INDEX IF NOT EXISTS "SplitGroupMember_groupId_status_idx"
  ON "SplitGroupMember"("groupId", "status");

CREATE INDEX IF NOT EXISTS "SplitGroupInvitation_groupId_status_idx"
  ON "SplitGroupInvitation"("groupId", "status");
