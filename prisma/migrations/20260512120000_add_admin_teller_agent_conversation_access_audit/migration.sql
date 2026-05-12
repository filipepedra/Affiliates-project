CREATE TABLE "admin_teller_agent_conversation_access_audits" (
    "id" TEXT NOT NULL,
    "adminUserId" TEXT NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "beforeMessageId" TEXT,
    "messageLimit" INTEGER NOT NULL,
    "returnedMessageCount" INTEGER NOT NULL,
    "hasMore" BOOLEAN NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "requestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_teller_agent_conversation_access_audits_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "admin_teller_agent_conversation_access_audits_adminUserId_createdAt_idx" ON "admin_teller_agent_conversation_access_audits"("adminUserId", "createdAt");
CREATE INDEX "admin_teller_agent_conversation_access_audits_targetUserId_createdAt_idx" ON "admin_teller_agent_conversation_access_audits"("targetUserId", "createdAt");
CREATE INDEX "admin_teller_agent_conversation_access_audits_threadId_createdAt_idx" ON "admin_teller_agent_conversation_access_audits"("threadId", "createdAt");

ALTER TABLE "admin_teller_agent_conversation_access_audits"
  ADD CONSTRAINT "admin_teller_agent_conversation_access_audits_adminUserId_fkey"
  FOREIGN KEY ("adminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "admin_teller_agent_conversation_access_audits"
  ADD CONSTRAINT "admin_teller_agent_conversation_access_audits_targetUserId_fkey"
  FOREIGN KEY ("targetUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
