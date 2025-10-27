import axios from "axios";
import { createCategoryTransactionsHook } from "./unified-transactions-shared";
import { useUnifiedTransactions } from "./use-unified-transactions";

export interface CategoryTransaction {
  id: string;
  transactionName: string;
  amount: number;
  transactionDateTime: Date | string;
  category: string | null;
  creditDebitType: string;
}

interface CategoryTransactionsResponse {
  success: boolean;
  data: {
    transactions: CategoryTransaction[];
    totalTransactions: number;
  };
  error?: string;
}

export const useCategoryTransactions =
  createCategoryTransactionsHook<CategoryTransaction>({
    useAggregatedHook: useUnifiedTransactions,
    buildQueryKey: ({ creditDebitType, categoryName }) => [
      "category-transactions",
      creditDebitType,
      categoryName ?? "",
    ],
    fetcher: async ({ creditDebitType, categoryName }) => {
      const response = await axios.get<CategoryTransactionsResponse>(
        `/api/unified-transactions?type=${creditDebitType}&category=${encodeURIComponent(categoryName)}`
      );

      if (!response.data.success) {
        throw new Error(response.data.error || "Erro ao buscar transações");
      }

      return response.data.data.transactions;
    },
    getTransactionDate: transaction => transaction.transactionDateTime,
  });
