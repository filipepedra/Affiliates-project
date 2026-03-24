import axios from "axios";
import {
  createUnifiedTransactionsHooks,
  UnifiedTransactionData,
} from "./unified-transactions-shared";
import { UnifiedTransactionsView } from "@/lib/unified-transactions";

interface ApiResponse {
  success: boolean;
  data: UnifiedTransactionData;
  view?: UnifiedTransactionsView;
  error?: string;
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

    return response.data.data;
  },
});

export const useUnifiedTransactions = baseUseUnifiedTransactions;

/**
 * Hook para obter dados de um mês específico
 */
export const useUnifiedTransactionsForMonth =
  baseUseUnifiedTransactionsForMonth;
