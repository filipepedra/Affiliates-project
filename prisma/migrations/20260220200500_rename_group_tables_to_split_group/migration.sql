ALTER TABLE "Group" RENAME TO "SplitGroup";
ALTER TABLE "GroupMember" RENAME TO "SplitGroupMember";
ALTER TABLE "GroupInvitation" RENAME TO "SplitGroupInvitation";

ALTER INDEX "Group_createdByUserId_idx" RENAME TO "SplitGroup_createdByUserId_idx";
ALTER INDEX "Group_deletedAt_idx" RENAME TO "SplitGroup_deletedAt_idx";
ALTER INDEX "GroupMember_groupId_leftAt_idx" RENAME TO "SplitGroupMember_groupId_leftAt_idx";
ALTER INDEX "GroupMember_userId_idx" RENAME TO "SplitGroupMember_userId_idx";
ALTER INDEX "GroupMember_groupId_userId_key" RENAME TO "SplitGroupMember_groupId_userId_key";
ALTER INDEX "GroupInvitation_token_key" RENAME TO "SplitGroupInvitation_token_key";
ALTER INDEX "GroupInvitation_email_idx" RENAME TO "SplitGroupInvitation_email_idx";
ALTER INDEX "GroupInvitation_status_idx" RENAME TO "SplitGroupInvitation_status_idx";
ALTER INDEX "GroupInvitation_groupId_idx" RENAME TO "SplitGroupInvitation_groupId_idx";

ALTER TABLE "SplitGroup" RENAME CONSTRAINT "Group_pkey" TO "SplitGroup_pkey";
ALTER TABLE "SplitGroup" RENAME CONSTRAINT "Group_createdByUserId_fkey" TO "SplitGroup_createdByUserId_fkey";

ALTER TABLE "SplitGroupMember" RENAME CONSTRAINT "GroupMember_pkey" TO "SplitGroupMember_pkey";
ALTER TABLE "SplitGroupMember" RENAME CONSTRAINT "GroupMember_groupId_fkey" TO "SplitGroupMember_groupId_fkey";
ALTER TABLE "SplitGroupMember" RENAME CONSTRAINT "GroupMember_userId_fkey" TO "SplitGroupMember_userId_fkey";

ALTER TABLE "SplitGroupInvitation" RENAME CONSTRAINT "GroupInvitation_pkey" TO "SplitGroupInvitation_pkey";
ALTER TABLE "SplitGroupInvitation" RENAME CONSTRAINT "GroupInvitation_groupId_fkey" TO "SplitGroupInvitation_groupId_fkey";
ALTER TABLE "SplitGroupInvitation" RENAME CONSTRAINT "GroupInvitation_invitedByUserId_fkey" TO "SplitGroupInvitation_invitedByUserId_fkey";

ALTER TABLE "TransactionSplit" RENAME CONSTRAINT "TransactionSplit_groupId_fkey" TO "TransactionSplit_splitGroupId_fkey";
