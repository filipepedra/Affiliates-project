import axios from "axios";
import { useQuery } from "@tanstack/react-query";
import {
  createUnifiedTransactionsHooks,
  UnifiedTransactionData,
} from "./unified-transactions-shared";
import { normalizeCategoryCollection } from "@/lib/categories/category-summary";
import { UnifiedTransactionsView } from "@/lib/unified-transactions";
import { getUnifiedTransactionsList } from "@/lib/api";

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

export function useCreditCardStatementTransactions(cardId?: string) {
  const query = useQuery({
    queryKey: ["credit-card-statement-transactions", cardId ?? ""],
    queryFn: async () => {
      if (!cardId) {
        return [];
      }

      const response = await getUnifiedTransactionsList({
        creditCardAccountId: cardId,
        statementMode: true,
        limit: 500,
      });

      return response.transactions;
    },
    enabled: !!cardId,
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
