import { useQuery } from "@tanstack/react-query";
import { getEligibleUnifiedTransactions } from "@/lib/api";
import type { UnifiedTransactionCreditDebitType } from "@/lib/unified-transactions";

export function useEligibleUnifiedTransactions(
  days: number = 90,
  creditDebitType: UnifiedTransactionCreditDebitType = "DEBITO",
  enabled: boolean = true
) {
  const query = useQuery({
    queryKey: ["eligible-unified-transactions", days, creditDebitType],
    queryFn: () => getEligibleUnifiedTransactions(days, creditDebitType),
    enabled,
    staleTime: 5 * 60 * 1000,
  });

  return {
    transactions: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
