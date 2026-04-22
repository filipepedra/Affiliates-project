import { useQuery } from "@tanstack/react-query";
import { getUserSplits, UserSplitInfo, UserSplitsData } from "@/lib/api";
import type { QueryControlOptions } from "./unified-transactions-shared";

export const EMPTY_SPLITS_DATA: UserSplitsData = {
  splits: [],
  byTransactionId: {},
};

const DEFAULT_SPLITS_MONTHS = 6;
const SPLITS_CACHE_TIME_MS = 5 * 60 * 1000;

export function useUserSplits(
  months: number = DEFAULT_SPLITS_MONTHS,
  options?: QueryControlOptions
) {
  const query = useQuery({
    queryKey: ["user-splits", months],
    queryFn: () => getUserSplits(months),
    enabled: options?.enabled ?? true,
    staleTime: SPLITS_CACHE_TIME_MS,
    retry: 2,
  });

  const data = query.data ?? EMPTY_SPLITS_DATA;

  return {
    splits: data.splits,
    splitsByTransactionId: data.byTransactionId,
    hasSplits: data.splits.length > 0,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}

export type { UserSplitInfo };
