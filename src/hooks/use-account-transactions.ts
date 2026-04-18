import { useInfiniteQuery } from "@tanstack/react-query";
import {
  getUnifiedTransactionsList,
  type UnifiedTransactionsListPageData,
} from "@/lib/api";

export interface UseAccountTransactionsOptions {
  enabled?: boolean;
  limit?: number;
}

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

export function useAccountTransactions(
  accountIds: string[],
  options?: UseAccountTransactionsOptions
) {
  const normalizedAccountIds = [...new Set(accountIds)].sort();
  const limit = options?.limit ?? 20;

  const query = useInfiniteQuery({
    queryKey: ["account-transactions", normalizedAccountIds, limit],
    queryFn: ({ pageParam }) =>
      getUnifiedTransactionsList({
        sourceType: "account",
        accountIds: normalizedAccountIds,
        limit,
        cursor: pageParam,
      }),
    getNextPageParam: lastPage =>
      lastPage.pagination.hasMore ? lastPage.pagination.nextCursor : undefined,
    enabled:
      normalizedAccountIds.length > 0 && (options?.enabled ?? true),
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
