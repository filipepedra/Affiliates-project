import { useQuery } from "@tanstack/react-query";
import { getUserSplits, UserSplitInfo, UserSplitsData } from "@/lib/api";

const EMPTY_SPLITS_DATA: UserSplitsData = {
  splits: [],
  byTransactionId: {},
};

export function useUserSplits(months: number = 6) {
  const query = useQuery({
    queryKey: ["user-splits", months],
    queryFn: () => getUserSplits(months),
    staleTime: 5 * 60 * 1000, // 5 minutes
  });

  const data = query.data ?? EMPTY_SPLITS_DATA;

  return {
    splits: data.splits,
    splitsByTransactionId: data.byTransactionId,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}

export type { UserSplitInfo };
