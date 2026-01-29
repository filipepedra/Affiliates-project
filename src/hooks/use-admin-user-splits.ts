import { useQuery } from "@tanstack/react-query";
import { getAdminUserSplits, UserSplitsData } from "@/lib/api";
import { EMPTY_SPLITS_DATA } from "@/hooks/use-user-splits";

const DEFAULT_SPLITS_MONTHS = 6;
const SPLITS_CACHE_TIME_MS = 5 * 60 * 1000;

export function useAdminUserSplits(
  userId?: string,
  months: number = DEFAULT_SPLITS_MONTHS
) {
  const query = useQuery({
    queryKey: ["admin", "user-splits", userId ?? "", months],
    queryFn: () => getAdminUserSplits({ userId: userId!, months }),
    enabled: !!userId,
    staleTime: SPLITS_CACHE_TIME_MS,
    retry: 2,
  });

  const data: UserSplitsData = query.data ?? EMPTY_SPLITS_DATA;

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
