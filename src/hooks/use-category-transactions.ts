import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import { useUnifiedTransactions } from "./use-unified-transactions";
import {
  buildCategoryMonthlyData,
  calculateMonthlyAverage,
  filterTransactionsByMonth,
  getCategoryMonthTotal,
} from "./unified-transactions-shared";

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

export function useCategoryTransactions(
  type: "expenses" | "income",
  monthIndex: number,
  categoryName: string | null
) {
  const creditDebitType = type === "expenses" ? "DEBITO" : "CREDITO";

  // Buscar dados agregados para calcular média mensal
  const { data: aggregatedData } = useUnifiedTransactions(type);

  // Buscar transações individuais da categoria
  const transactionsQuery = useQuery({
    queryKey: ["category-transactions", creditDebitType, categoryName],
    queryFn: async (): Promise<CategoryTransaction[]> => {
      if (!categoryName) return [];

      const response = await axios.get<CategoryTransactionsResponse>(
        `/api/unified-transactions?type=${creditDebitType}&category=${encodeURIComponent(categoryName)}`
      );

      if (!response.data.success) {
        throw new Error(response.data.error || "Erro ao buscar transações");
      }

      return response.data.data.transactions;
    },
    enabled: !!categoryName,
    staleTime: 5 * 60 * 1000, // 5 minutos
    retry: 2,
  });

  // Calcular valores mensais da categoria para os últimos 6 meses
  const monthlyData = buildCategoryMonthlyData(aggregatedData, categoryName);

  // Calcular média mensal dos 5 meses anteriores (excluindo o mês atual) para a categoria
  const monthlyAverage = calculateMonthlyAverage(monthlyData);

  // Total do mês selecionado para a categoria
  const monthTotal = getCategoryMonthTotal(
    aggregatedData,
    categoryName,
    monthIndex
  );

  const transactionsForMonth = filterTransactionsByMonth(
    transactionsQuery.data,
    monthIndex,
    transaction => transaction.transactionDateTime
  );

  return {
    transactions: transactionsForMonth,
    isLoading: transactionsQuery.isLoading,
    error: transactionsQuery.error as Error | null,
    monthlyAverage,
    monthTotal,
    monthlyData, // Dados para o gráfico
  };
}
