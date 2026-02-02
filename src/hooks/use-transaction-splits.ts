import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  getTransactionSplitIds,
  getTransactionSplits,
} from "@/lib/api";

export function useTransactionSplitsInfinite(groupId: string | undefined) {
  const query = useInfiniteQuery({
    queryKey: ["transaction-splits-infinite", groupId],
    queryFn: ({ pageParam }) => {
      if (!groupId) {
        throw new Error("Grupo invÃ¡lido");
      }
      return getTransactionSplits(groupId, {
        cursor: pageParam,
        limit: 20,
      });
    },
    getNextPageParam: lastPage =>
      lastPage.pagination.hasMore ? lastPage.pagination.nextCursor : undefined,
    enabled: Boolean(groupId),
    initialPageParam: undefined as string | undefined,
  });

  const splits = query.data?.pages.flatMap(page => page.data) ?? [];

  return {
    splits,
    pagination: query.data?.pages.at(-1)?.pagination,
    hasMore: query.hasNextPage ?? false,
    isLoading: query.isLoading,
    isFetchingNextPage: query.isFetchingNextPage,
    error: query.error,
    refetch: query.refetch,
    fetchNextPage: query.fetchNextPage,
  };
}

export function useTransactionSplitIds(
  groupId: string | undefined,
  days: number = 30
) {
  const query = useQuery({
    queryKey: ["transaction-split-ids", groupId, days],
    queryFn: () => {
      if (!groupId) {
        throw new Error("Grupo invÃ¡lido");
      }
      return getTransactionSplitIds(groupId, days);
    },
    enabled: Boolean(groupId),
  });

  return {
    splitIds: query.data ?? new Set<string>(),
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
