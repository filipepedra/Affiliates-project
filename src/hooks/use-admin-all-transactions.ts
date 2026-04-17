import { useQuery } from "@tanstack/react-query";
import { getAdminUnifiedTransactionsList } from "@/lib/api";
import { SerializedTransaction } from "@/lib/serializers/transaction";

export function useAdminAllTransactions(userId?: string) {
  const query = useQuery<{ transactions: SerializedTransaction[] }, Error>({
    queryKey: [
      "admin",
      "all-transactions",
      "exclude-registered-settlements",
      userId ?? "",
    ],
    queryFn: async () => {
      if (!userId) {
        return { transactions: [] };
      }

      const response = await getAdminUnifiedTransactionsList({
        userId,
        limit: 500,
        excludeRegisteredSettlements: true,
      });

      return { transactions: response.transactions };
    },
    enabled: !!userId,
    staleTime: 5 * 60 * 1000,
  });

  return {
    allTransactions: query.data?.transactions ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
