import { getAdminUnifiedTransactionsSummary } from "@/lib/api";
import {
  EMPTY_UNIFIED_TRANSACTIONS_SUMMARY,
  getMonthlyCategoryPercentages,
  useUnifiedTransactionsQuery,
  UnifiedTransactionData,
} from "./unified-transactions-shared";

export function useAdminUnifiedTransactions(
  type: "expenses" | "income",
  userId?: string
) {
  const creditDebitType = type === "expenses" ? "DEBITO" : "CREDITO";

  return useUnifiedTransactionsQuery({
    queryKey: ["admin", "unified-transactions", creditDebitType, userId ?? ""],
    enabled: !!userId,
    fetcher: async (): Promise<UnifiedTransactionData> => {
      if (!userId) {
        return EMPTY_UNIFIED_TRANSACTIONS_SUMMARY;
      }

      return getAdminUnifiedTransactionsSummary({
        userId,
        type: creditDebitType,
      });
    },
  });
}

export function useAdminUnifiedTransactionsForMonth(
  type: "expenses" | "income",
  monthIndex: number,
  userId?: string
) {
  const { data, ...rest } = useAdminUnifiedTransactions(type, userId);

  const { categoriesWithPercentages, monthlyTotal } =
    getMonthlyCategoryPercentages(data, monthIndex);

  return {
    ...rest,
    data: categoriesWithPercentages,
    monthlyTotal,
  };
}
