import {
  getAdminUnifiedTransactionsList,
  getAdminUnifiedTransactionsSummary,
} from "@/lib/api";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  createUnifiedTransactionsHooks,
  EMPTY_UNIFIED_TRANSACTIONS_SUMMARY,
  UnifiedTransactionData,
} from "./unified-transactions-shared";
import type { CreditCardStatementTransactionsHookResult } from "./use-unified-transactions";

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

const CREDIT_CARD_STATEMENT_PAGE_SIZE = 20;

export function useAdminCreditCardStatementTransactions(
  cardId?: string,
  userId?: string
): CreditCardStatementTransactionsHookResult {
  const query = useInfiniteQuery({
    queryKey: [
      "admin",
      "credit-card-statement-transactions",
      userId ?? "",
      cardId ?? "",
      CREDIT_CARD_STATEMENT_PAGE_SIZE,
    ],
    queryFn: async ({ pageParam }) => {
      if (!cardId || !userId) {
        throw new Error("Cartão inválido");
      }

      return getAdminUnifiedTransactionsList({
        userId,
        creditCardAccountId: cardId,
        statementMode: true,
        limit: CREDIT_CARD_STATEMENT_PAGE_SIZE,
        cursor: pageParam,
      });
    },
    getNextPageParam: lastPage =>
      lastPage.pagination.hasMore ? lastPage.pagination.nextCursor : undefined,
    enabled: !!cardId && !!userId,
    staleTime: 5 * 60 * 1000,
    retry: 2,
    initialPageParam: undefined as string | undefined,
  });

  return {
    transactions: query.data?.pages.flatMap(page => page.transactions) ?? [],
    hasMore: query.hasNextPage ?? false,
    fetchNextPage: query.fetchNextPage,
    isLoadingTransactions: query.isLoading,
    isFetchedTransactions: query.isFetched,
    isFetchingNextPage: query.isFetchingNextPage,
    errorTransactions: query.error ?? null,
  };
}
