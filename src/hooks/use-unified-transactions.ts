import axios from "axios";
import {
  createUnifiedTransactionsHooks,
  UnifiedTransactionData,
} from "./unified-transactions-shared";
import { normalizeCategoryForDisplay } from "@/lib/categories/category-display";
import { UnifiedTransactionsView } from "@/lib/unified-transactions";

interface ApiResponse {
  success: boolean;
  data: UnifiedTransactionData;
  view?: UnifiedTransactionsView;
  error?: string;
}

function normalizeCategoryCollection(
  categories: Array<{ name: string; value: number }>
) {
  const aggregated = new Map<string, number>();

  for (const category of categories) {
    const normalizedName = normalizeCategoryForDisplay(category.name);
    const previousValue = aggregated.get(normalizedName) ?? 0;
    aggregated.set(normalizedName, previousValue + category.value);
  }

  return Array.from(aggregated.entries())
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);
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
