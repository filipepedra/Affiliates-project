"use client";

import { AgentChatPage } from "@/components/agent-chat-page";
import { withAuth } from "@/hoc/withAuth";

function TellerAgentPage() {
  return (
    <AgentChatPage
      api="/api/teller-agent"
      placeholder="Pergunte sobre seus dados financeiros..."
    />
  );
}

export default withAuth(TellerAgentPage);
