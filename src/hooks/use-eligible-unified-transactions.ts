import { useQuery } from "@tanstack/react-query";
import { getEligibleUnifiedTransactions } from "@/lib/api";

export function useEligibleUnifiedTransactions(days: number = 90) {
  const query = useQuery({
    queryKey: ["eligible-unified-transactions", days],
    queryFn: () => getEligibleUnifiedTransactions(days),
  });

  return {
    transactions: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
