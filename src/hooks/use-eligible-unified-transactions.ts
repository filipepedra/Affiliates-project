import { useQuery } from "@tanstack/react-query";
import { getEligibleUnifiedTransactions } from "@/lib/api";

export function useEligibleUnifiedTransactions(
  days: number = 90,
  creditDebitType: "DEBITO" | "CREDITO" = "DEBITO"
) {
  const query = useQuery({
    queryKey: ["eligible-unified-transactions", days, creditDebitType],
    queryFn: () => getEligibleUnifiedTransactions(days, creditDebitType),
  });

  return {
    transactions: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
