import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  getAdminTellerAgentConversationDetail,
  getAdminTellerAgentConversations,
} from "@/lib/api";
import {
  ADMIN_TELLER_AGENT_CONVERSATION_DEFAULT_MESSAGE_LIMIT,
  type AdminTellerAgentConversationDetail,
  type AdminTellerAgentPeriodDays,
} from "@/lib/admin/teller-agent-conversations.types";

const ADMIN_TELLER_AGENT_QUERY_STALE_TIME_MS = 30_000;
const ADMIN_TELLER_AGENT_DETAIL_MAX_PAGES = 5;

function selectAdminTellerAgentConversationDetail(data: {
  pages: AdminTellerAgentConversationDetail[];
}) {
  const latestPage = data.pages[0];
  const olderPages = data.pages.slice(1).reverse();
  return {
    ...latestPage,
    messages: [
      ...olderPages.flatMap(page => page.messages),
      ...latestPage.messages,
    ],
    pagination: data.pages[data.pages.length - 1].pagination,
  };
}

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
    staleTime: ADMIN_TELLER_AGENT_QUERY_STALE_TIME_MS,
  });
}

export function useAdminTellerAgentConversationDetail(
  threadId?: string,
  options: { enabled?: boolean; limit?: number } = {}
) {
  const query = useInfiniteQuery({
    queryKey: [
      "admin",
      "teller-agent",
      "conversation",
      threadId ?? "",
      options.limit ?? ADMIN_TELLER_AGENT_CONVERSATION_DEFAULT_MESSAGE_LIMIT,
    ],
    enabled: Boolean(threadId) && (options.enabled ?? true),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      getAdminTellerAgentConversationDetail(threadId as string, {
        beforeMessageId: pageParam,
        limit: options.limit,
      }),
    getNextPageParam: lastPage =>
      lastPage.pagination.hasMore
        ? (lastPage.pagination.nextBeforeMessageId ?? undefined)
        : undefined,
    maxPages: ADMIN_TELLER_AGENT_DETAIL_MAX_PAGES,
    select: selectAdminTellerAgentConversationDetail,
    staleTime: ADMIN_TELLER_AGENT_QUERY_STALE_TIME_MS,
  });

  return {
    ...query,
    loadOlderMessages: query.fetchNextPage,
    isLoadingOlderMessages: query.isFetchingNextPage,
  };
}
