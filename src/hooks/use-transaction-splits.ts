import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { getTransactionSplitIds, getTransactionSplits } from "@/lib/api";

export function useTransactionSplitsInfinite(
  groupId: string | undefined,
  options?: {
    view?: "active" | "history";
    enabled?: boolean;
    historyEndAt?: string;
    historyStartAfter?: string;
  }
) {
  const view = options?.view ?? "active";
  const query = useInfiniteQuery({
    queryKey: [
      "transaction-splits-infinite",
      view,
      groupId,
      options?.historyEndAt,
      options?.historyStartAfter,
    ],
    queryFn: ({ pageParam }) => {
      if (!groupId) {
        throw new Error("Grupo inválido");
      }
      return getTransactionSplits(groupId, {
        cursor: pageParam,
        limit: 20,
        view,
        historyEndAt: options?.historyEndAt,
        historyStartAfter: options?.historyStartAfter,
      });
    },
    getNextPageParam: lastPage =>
      lastPage.pagination.hasMore ? lastPage.pagination.nextCursor : undefined,
    enabled: Boolean(groupId) && (options?.enabled ?? true),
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
  days: number = 90
) {
  const query = useQuery({
    queryKey: ["transaction-split-ids", groupId, days],
    queryFn: () => {
      if (!groupId) {
        throw new Error("Grupo inválido");
      }
      return getTransactionSplitIds(groupId, days);
    },
    enabled: Boolean(groupId),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  return {
    splitIds: query.data ?? new Set<string>(),
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
