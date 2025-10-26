import { useQuery } from "@tanstack/react-query";
import { getAdminCategoryTransactions } from "@/lib/api";
import { useAdminUnifiedTransactions } from "./use-admin-unified-transactions";
import { SerializedTransaction } from "@/lib/serializers/transaction";
import {
  buildCategoryMonthlyData,
  calculateMonthlyAverage,
  filterTransactionsByMonth,
  getCategoryMonthTotal,
} from "./unified-transactions-shared";

export function useAdminCategoryTransactions(
  type: "expenses" | "income",
  monthIndex: number,
  categoryName: string | null,
  userId?: string
) {
  const creditDebitType = type === "expenses" ? "DEBITO" : "CREDITO";

  const { data: aggregatedData } = useAdminUnifiedTransactions(type, userId);

  const transactionsQuery = useQuery<SerializedTransaction[], Error>({
    queryKey: [
      "admin",
      "category-transactions",
      creditDebitType,
      categoryName ?? "",
      userId ?? "",
    ],
    queryFn: async () => {
      if (!categoryName || !userId) {
        return [];
      }

      const response = await getAdminCategoryTransactions({
        userId,
        type: creditDebitType,
        category: categoryName,
      });

      return response.transactions;
    },
    enabled: !!categoryName && !!userId,
    staleTime: 5 * 60 * 1000,
  });

  const monthlyData = buildCategoryMonthlyData(aggregatedData, categoryName);
  const monthlyAverage = calculateMonthlyAverage(monthlyData);
  const monthTotal = getCategoryMonthTotal(
    aggregatedData,
    categoryName,
    monthIndex
  );

  const transactionsForMonth = filterTransactionsByMonth(
    transactionsQuery.data,
    monthIndex,
    transaction => transaction.dateTime
  );

  return {
    transactions: transactionsForMonth,
    isLoading: transactionsQuery.isLoading,
    error: transactionsQuery.error,
    monthlyAverage,
    monthTotal,
    monthlyData,
  };
}
