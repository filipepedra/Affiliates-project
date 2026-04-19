import { useQuery } from "@tanstack/react-query";
import { getHomeFinancialSummary } from "@/lib/api";
import { useCurrentUser } from "@/hooks/use-current-user";
import type { HomeFinancialSummary } from "@/lib/home-financial-summary";

export function useHomeFinancialSummary() {
  const { user, isFetched: isCurrentUserFetched } = useCurrentUser();

  const query = useQuery<HomeFinancialSummary>({
    queryKey: [
      "home-financial-summary",
      user?.id ?? null,
      user?.monthStartDay ?? 1,
    ],
    queryFn: getHomeFinancialSummary,
    enabled: isCurrentUserFetched && !!user,
    staleTime: 5 * 60 * 1000,
  });

  return {
    homeFinancialSummary: query.data ?? null,
    isLoadingHomeFinancialSummary: !isCurrentUserFetched || query.isPending,
    errorHomeFinancialSummary: query.error,
  };
}
