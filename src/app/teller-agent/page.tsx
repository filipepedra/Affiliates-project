"use client";

import { AgentChatPage } from "@/components/agent-chat-page";
import { withAuth } from "@/hoc/withAuth";

function TellerAgentPage() {
  return (
    <AgentChatPage
      api="/api/teller-agent"
      layout="page"
      placeholder="Fale com a Teller"
    />
  );
}

export default withAuth(TellerAgentPage);
