import { useQuery } from "@tanstack/react-query";
import {
  getHomeFinancialSummary,
  type HomeFinancialSummary,
} from "@/lib/api";

export function useHomeFinancialSummary() {
  const query = useQuery<HomeFinancialSummary>({
    queryKey: ["home-financial-summary"],
    queryFn: getHomeFinancialSummary,
  });

  return {
    homeFinancialSummary: query.data ?? null,
    isLoadingHomeFinancialSummary: query.isLoading,
    errorHomeFinancialSummary: query.error,
  };
}
