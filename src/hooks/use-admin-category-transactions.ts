import { getAdminCategoryTransactions } from "@/lib/api";
import { useAdminUnifiedTransactions } from "./use-admin-unified-transactions";
import { createCategoryTransactionsHook } from "./unified-transactions-shared";
import {
  CategoryTransaction,
  normalizeCategoryTransaction,
} from "./use-category-transactions";

export const useAdminCategoryTransactions =
  createCategoryTransactionsHook<CategoryTransaction>({
    useAggregatedHook: useAdminUnifiedTransactions,
    buildQueryKey: ({ creditDebitType, categoryName, userId }) => [
      "admin",
      "category-transactions",
      creditDebitType,
      categoryName ?? "",
      userId ?? "",
    ],
    getEnabled: ({ categoryName, userId }) => !!categoryName && !!userId,
    fetcher: async ({ creditDebitType, categoryName, userId }) => {
      if (!userId) {
        return [];
      }

      const response = await getAdminCategoryTransactions({
        userId,
        type: creditDebitType,
        category: categoryName,
      });

      return response.transactions.map(normalizeCategoryTransaction);
    },
    getTransactionDate: transaction => transaction.transactionDateTime,
  });
