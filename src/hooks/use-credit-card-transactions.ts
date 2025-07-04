import { useQuery } from "@tanstack/react-query";
import { getCreditCardTransactions } from "@/lib/api";

export function useCreditCardTransactions(accountId: string) {
  const getCreditCardTransactionsQuery = useQuery({
    queryKey: ["credit-card-transactions", accountId],
    queryFn: () => getCreditCardTransactions(accountId),
    enabled: !!accountId,
  });

  return {
    transactions: getCreditCardTransactionsQuery.data ?? [],
    isLoadingTransactions: getCreditCardTransactionsQuery.isLoading,
    isFetchedTransactions: getCreditCardTransactionsQuery.isFetched,
    errorTransactions: getCreditCardTransactionsQuery.error,
  };
}
