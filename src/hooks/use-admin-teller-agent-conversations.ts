import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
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
  options: { enabled?: boolean; limit?: number } = {}
) {
  const query = useInfiniteQuery({
    queryKey: [
      "admin",
      "teller-agent",
      "conversation",
      threadId ?? "",
      options.limit ?? 200,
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
    select: data => {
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
    },
  });

  return {
    ...query,
    loadOlderMessages: query.fetchNextPage,
    isLoadingOlderMessages: query.isFetchingNextPage,
  };
}
