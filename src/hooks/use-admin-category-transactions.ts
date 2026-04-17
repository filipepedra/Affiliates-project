import { useMemo } from "react";
import { getAdminCategoryTransactions } from "@/lib/api";
import { useAdminUnifiedTransactions } from "./use-admin-unified-transactions";
import { createCategoryTransactionsHook } from "./unified-transactions-shared";
import {
  CategoryTransaction,
  normalizeCategoryTransaction,
} from "./use-category-transactions";

function createAdminCategoryTransactionsHook(monthStartDay: number) {
  return createCategoryTransactionsHook<CategoryTransaction>({
    useAggregatedHook: useAdminUnifiedTransactions,
    buildQueryKey: ({ creditDebitType, categoryName, userId }) => [
      "admin",
      "category-transactions",
      creditDebitType,
      creditDebitType === "DEBITO" ? "exclude-registered-settlements" : "all",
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
        excludeRegisteredSettlements: creditDebitType === "DEBITO",
      });

      return response.transactions.map(normalizeCategoryTransaction);
    },
    getTransactionDate: transaction =>
      transaction.transactionDateTime ?? transaction.dateTime,
    getMonthStartDay: () => monthStartDay,
  });
}

export function useAdminCategoryTransactions(
  type: "expenses" | "income",
  monthIndex: number,
  categoryName: string | null,
  userId?: string,
  monthStartDay?: number
) {
  const normalizedMonthStartDay = monthStartDay ?? 1;
  const useCategoryTransactions = useMemo(
    () => createAdminCategoryTransactionsHook(normalizedMonthStartDay),
    [normalizedMonthStartDay]
  );

  return useCategoryTransactions(type, monthIndex, categoryName, userId);
}
