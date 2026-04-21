import { AgentChatPage } from "@/components/agent-chat-page";

export default function TellerAgentPage() {
  return (
    <AgentChatPage
      api="/api/teller-agent"
      placeholder="Pergunte sobre seus dados financeiros..."
    />
  );
}
