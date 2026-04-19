import { useInfiniteQuery } from "@tanstack/react-query";
import {
  getAdminUnifiedTransactionsList,
  type UnifiedTransactionsListPageData,
} from "@/lib/api";
import type { UseAccountTransactionsOptions } from "./use-account-transactions";

function buildEmptyPage(limit: number): UnifiedTransactionsListPageData {
  return {
    transactions: [],
    totalTransactions: 0,
    pagination: {
      nextCursor: null,
      hasMore: false,
      limit,
    },
  };
}

export function useAdminAccountTransactions(
  accountIds: string[],
  userId?: string,
  options?: UseAccountTransactionsOptions
) {
  const normalizedAccountIds = [...new Set(accountIds)].sort();
  const limit = options?.limit ?? 20;

  const query = useInfiniteQuery({
    queryKey: [
      "admin",
      "account-transactions",
      userId ?? "",
      normalizedAccountIds,
      limit,
    ],
    queryFn: ({ pageParam }) => {
      if (!userId) {
        return buildEmptyPage(limit);
      }

      return getAdminUnifiedTransactionsList({
        userId,
        sourceType: "account",
        accountIds: normalizedAccountIds,
        limit,
        cursor: pageParam,
      });
    },
    getNextPageParam: lastPage =>
      lastPage.pagination.hasMore ? lastPage.pagination.nextCursor : undefined,
    enabled:
      Boolean(userId) &&
      normalizedAccountIds.length > 0 &&
      (options?.enabled ?? true),
    initialPageParam: undefined as string | undefined,
    staleTime: 5 * 60 * 1000,
    retry: 2,
  });

  return {
    transactions: query.data?.pages.flatMap(page => page.transactions) ?? [],
    pagination:
      query.data?.pages.at(-1)?.pagination ?? buildEmptyPage(limit).pagination,
    hasMore: query.hasNextPage ?? false,
    isLoading: query.isLoading,
    isFetchingNextPage: query.isFetchingNextPage,
    error: query.error ?? null,
    refetch: query.refetch,
    fetchNextPage: query.fetchNextPage,
  };
}
