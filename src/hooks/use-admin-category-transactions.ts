import { getAdminCategoryTransactions } from "@/lib/api";
import { SerializedTransaction } from "@/lib/serializers/transaction";
import { useAdminUnifiedTransactions } from "./use-admin-unified-transactions";
import { createCategoryTransactionsHook } from "./unified-transactions-shared";

export const useAdminCategoryTransactions =
  createCategoryTransactionsHook<SerializedTransaction>({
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

      return response.transactions;
    },
    getTransactionDate: transaction => transaction.dateTime,
  });
