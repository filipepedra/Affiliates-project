import axios from "axios";
import {
  createStatementTransactionsHook,
  createUnifiedTransactionsHooks,
  CreditCardStatementTransactionsHookResult,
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
export type { CreditCardStatementTransactionsHookResult };

/**
 * Hook para obter dados de um mês específico
 */
export const useUnifiedTransactionsForMonth =
  baseUseUnifiedTransactionsForMonth;
const useStatementTransactionsBase = createStatementTransactionsHook({
  buildQueryKey: ({ cardIdsKey, limit }) => [
    "credit-card-statement-transactions",
    cardIdsKey,
    limit,
  ],
  fetcher: async ({ cardIds, limit, cursor, knownTotalTransactions }) =>
    getUnifiedTransactionsList({
      creditCardAccountIds: cardIds,
      statementMode: true,
      skipTotalCount: true,
      limit,
      cursor,
      knownTotalTransactions,
    }),
});

export function useCreditCardStatementTransactions(
  cardIds: string[],
  options?: {
    enabled?: boolean;
    limit?: number;
  }
): CreditCardStatementTransactionsHookResult {
  return useStatementTransactionsBase(cardIds, undefined, {
    enabled: options?.enabled,
    limit: options?.limit ?? CREDIT_CARD_STATEMENT_PAGE_SIZE,
  });
}
