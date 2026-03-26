import { useQuery } from "@tanstack/react-query";
import { getEligibleUnifiedTransactions } from "@/lib/api";
import type { UnifiedTransactionCreditDebitType } from "@/lib/unified-transactions";

export function useEligibleUnifiedTransactions(
  days: number = 90,
  creditDebitType: UnifiedTransactionCreditDebitType = "DEBITO",
  enabled: boolean = true,
  options?: {
    groupId?: string;
    excludeInternalGroupTransfers?: boolean;
    excludeRegisteredSettlements?: boolean;
  }
) {
  const query = useQuery({
    queryKey: [
      "eligible-unified-transactions",
      days,
      creditDebitType,
      options?.groupId ?? null,
      options?.excludeInternalGroupTransfers ?? false,
      options?.excludeRegisteredSettlements ?? false,
    ],
    queryFn: () =>
      getEligibleUnifiedTransactions(days, creditDebitType, options),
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
