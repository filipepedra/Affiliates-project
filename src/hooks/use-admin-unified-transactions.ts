import {
  getAdminUnifiedTransactionsList,
  getAdminUnifiedTransactionsSummary,
} from "@/lib/api";
import { useQuery } from "@tanstack/react-query";
import {
  createUnifiedTransactionsHooks,
  EMPTY_UNIFIED_TRANSACTIONS_SUMMARY,
  UnifiedTransactionData,
} from "./unified-transactions-shared";

const {
  useUnifiedTransactions: baseUseAdminUnifiedTransactions,
  useUnifiedTransactionsForMonth: baseUseAdminUnifiedTransactionsForMonth,
} = createUnifiedTransactionsHooks({
  buildQueryKey: ({ creditDebitType, userId }) => [
    "admin",
    "unified-transactions",
    creditDebitType,
    creditDebitType === "DEBITO" ? "exclude-registered-settlements" : "all",
    userId ?? "",
  ],
  getEnabled: ({ userId }) => !!userId,
  getPlaceholderData: () => EMPTY_UNIFIED_TRANSACTIONS_SUMMARY,
  fetcher: async ({
    creditDebitType,
    userId,
  }): Promise<UnifiedTransactionData> => {
    if (!userId) {
      return EMPTY_UNIFIED_TRANSACTIONS_SUMMARY;
    }

    const summary = await getAdminUnifiedTransactionsSummary({
      userId,
      type: creditDebitType,
      excludeRegisteredSettlements: creditDebitType === "DEBITO",
    });

    return summary;
  },
});

export const useAdminUnifiedTransactions = baseUseAdminUnifiedTransactions;

export const useAdminUnifiedTransactionsForMonth =
  baseUseAdminUnifiedTransactionsForMonth;

export function useAdminCreditCardStatementTransactions(
  cardId?: string,
  userId?: string
) {
  const query = useQuery({
    queryKey: [
      "admin",
      "credit-card-statement-transactions",
      userId ?? "",
      cardId ?? "",
    ],
    queryFn: async () => {
      if (!cardId || !userId) {
        return [];
      }

      const response = await getAdminUnifiedTransactionsList({
        userId,
        creditCardAccountId: cardId,
        statementMode: true,
        limit: 500,
      });

      return response.transactions;
    },
    enabled: !!cardId && !!userId,
    staleTime: 5 * 60 * 1000,
    retry: 2,
  });

  return {
    transactions: query.data ?? [],
    isLoadingTransactions: query.isLoading,
    isFetchedTransactions: query.isFetched,
    errorTransactions: query.error ?? null,
  };
}
