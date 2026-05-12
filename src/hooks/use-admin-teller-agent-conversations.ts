import { useQuery } from "@tanstack/react-query";
import {
  getAdminTellerAgentConversationDetail,
  getAdminTellerAgentConversations,
} from "@/lib/api";
import type { AdminTellerAgentPeriodDays } from "@/lib/admin/teller-agent-conversations.types";

interface UseAdminTellerAgentConversationsOptions {
  page?: number;
  periodDays?: AdminTellerAgentPeriodDays;
  search?: string;
  userId?: string;
  threadId?: string;
  enabled?: boolean;
}

export function useAdminTellerAgentConversations({
  page = 1,
  periodDays = 90,
  search = "",
  userId = "",
  threadId = "",
  enabled = true,
}: UseAdminTellerAgentConversationsOptions = {}) {
  return useQuery({
    queryKey: [
      "admin",
      "teller-agent",
      "conversations",
      page,
      periodDays,
      search,
      userId,
      threadId,
    ],
    enabled,
    queryFn: () =>
      getAdminTellerAgentConversations({
        page,
        periodDays,
        search,
        userId,
        threadId,
      }),
  });
}

export function useAdminTellerAgentConversationDetail(
  threadId?: string,
  options: { enabled?: boolean } = {}
) {
  return useQuery({
    queryKey: ["admin", "teller-agent", "conversation", threadId ?? ""],
    enabled: Boolean(threadId) && (options.enabled ?? true),
    queryFn: () => getAdminTellerAgentConversationDetail(threadId as string),
  });
}
