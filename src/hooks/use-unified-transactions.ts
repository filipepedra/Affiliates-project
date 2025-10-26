import axios from "axios";
import {
  getMonthlyCategoryPercentages,
  UnifiedTransactionData,
  useUnifiedTransactionsQuery,
} from "./unified-transactions-shared";

interface ApiResponse {
  success: boolean;
  data: UnifiedTransactionData;
  error?: string;
}

export function useUnifiedTransactions(type: "expenses" | "income") {
  const creditDebitType = type === "expenses" ? "DEBITO" : "CREDITO";

  return useUnifiedTransactionsQuery({
    queryKey: ["unified-transactions", creditDebitType],
    fetcher: async () => {
      const response = await axios.get<ApiResponse>(
        `/api/unified-transactions?type=${creditDebitType}`
      );

      if (!response.data.success) {
        throw new Error(response.data.error || "Erro ao buscar transações");
      }

      return response.data.data;
    },
  });
}

/**
 * Hook para obter dados de um mês específico
 */
export function useUnifiedTransactionsForMonth(
  type: "expenses" | "income",
  monthIndex: number
) {
  const { data, ...rest } = useUnifiedTransactions(type);
  const { categoriesWithPercentages, monthlyTotal } =
    getMonthlyCategoryPercentages(data, monthIndex);

  return {
    ...rest,
    data: categoriesWithPercentages,
    monthlyTotal,
  };
}
