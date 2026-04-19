import axios from "axios";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  createUnifiedTransactionsHooks,
  UnifiedTransactionData,
} from "./unified-transactions-shared";
import { normalizeCategoryCollection } from "@/lib/categories/category-summary";
import { UnifiedTransactionsView } from "@/lib/unified-transactions";
import { getUnifiedTransactionsList } from "@/lib/api";
import { CREDIT_CARD_STATEMENT_PAGE_SIZE } from "@/lib/unified-transactions-constants";

interface ApiResponse {
  success: boolean;
  data: UnifiedTransactionData;
  view?: UnifiedTransactionsView;
  error?: string;
}

function normalizeSummaryForDisplay(data: UnifiedTransactionData) {
  return {
    ...data,
    categoriesByMonth: data.categoriesByMonth.map(month => ({
      ...month,
      categories: normalizeCategoryCollection(month.categories),
    })),
    overallCategories: normalizeCategoryCollection(data.overallCategories),
  };
}

const {
  useUnifiedTransactions: baseUseUnifiedTransactions,
  useUnifiedTransactionsForMonth: baseUseUnifiedTransactionsForMonth,
} = createUnifiedTransactionsHooks({
  buildQueryKey: ({ creditDebitType }) => [
    "unified-transactions",
    creditDebitType,
  ],
  fetcher: async ({ creditDebitType }) => {
    const excludeSettlementsQuery =
      creditDebitType === "DEBITO" ? "&excludeRegisteredSettlements=1" : "";
    const response = await axios.get<ApiResponse>(
      `/api/unified-transactions?type=${creditDebitType}${excludeSettlementsQuery}`
    );

    if (!response.data.success) {
      throw new Error(response.data.error || "Erro ao buscar transações");
    }

    return normalizeSummaryForDisplay(response.data.data);
  },
});

export const useUnifiedTransactions = baseUseUnifiedTransactions;

/**
 * Hook para obter dados de um mês específico
 */
export const useUnifiedTransactionsForMonth =
  baseUseUnifiedTransactionsForMonth;

export interface CreditCardStatementTransactionsHookResult {
  transactions: Awaited<
    ReturnType<typeof getUnifiedTransactionsList>
  >["transactions"];
  hasMore: boolean;
  fetchNextPage: () => Promise<unknown>;
  isLoadingTransactions: boolean;
  isFetchedTransactions: boolean;
  isFetchingNextPage: boolean;
  errorTransactions: Error | null;
}

export function useCreditCardStatementTransactions(
  cardIds: string[],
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
      "credit-card-statement-transactions",
      [...selectedCardIds].sort().join(","),
      limit,
    ],
    queryFn: async ({ pageParam }) => {
      if (selectedCardIds.length === 0) {
        throw new Error("Cartão inválido");
      }

      return getUnifiedTransactionsList({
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
