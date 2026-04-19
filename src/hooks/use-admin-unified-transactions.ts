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
import { CREDIT_CARD_STATEMENT_PAGE_SIZE } from "@/lib/unified-transactions-constants";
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

export function useAdminCreditCardStatementTransactions(
  cardIds: string[],
  userId?: string,
  options?: {
    enabled?: boolean;
    limit?: number;
  }
): CreditCardStatementTransactionsHookResult {
  const selectedCardIds = [...new Set(cardIds)].filter(Boolean);
  const limit = options?.limit ?? CREDIT_CARD_STATEMENT_PAGE_SIZE;
  const enabled = (options?.enabled ?? true) && selectedCardIds.length > 0;

  const query = useInfiniteQuery({
    queryKey: [
      "admin",
      "credit-card-statement-transactions",
      userId ?? "",
      [...selectedCardIds].sort().join(","),
      limit,
    ],
    queryFn: async ({ pageParam }) => {
      if (selectedCardIds.length === 0 || !userId) {
        throw new Error("Cartão inválido");
      }

      return getAdminUnifiedTransactionsList({
        userId,
        creditCardAccountIds: selectedCardIds,
        statementMode: true,
        limit,
        cursor: pageParam,
      });
    },
    getNextPageParam: lastPage =>
      lastPage.pagination.hasMore ? lastPage.pagination.nextCursor : undefined,
    enabled,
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
