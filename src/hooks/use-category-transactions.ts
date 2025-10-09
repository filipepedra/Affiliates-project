import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import { useUnifiedTransactions } from "./use-unified-transactions";
import { format, subMonths, startOfMonth } from "date-fns";
import { denormalizeCategoryName } from "@/lib/category-mapping";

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

      // Converter nome de exibição para nome do banco
      const dbCategoryName = denormalizeCategoryName(categoryName);

      const response = await axios.get<CategoryTransactionsResponse>(
        `/api/unified-transactions?type=${creditDebitType}&category=${encodeURIComponent(dbCategoryName)}`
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
  const monthlyData = (() => {
    if (!categoryName || !aggregatedData) return [];

    return aggregatedData.categoriesByMonth.map(monthData => {
      const categoryData = monthData.categories.find(
        c => c.name === categoryName
      );
      return {
        date: monthData.month, // Usar 'date' ao invés de 'month' para compatibilidade
        total: categoryData?.value || 0,
      };
    });
  })();

  // Calcular média mensal dos 5 meses anteriores (excluindo o mês atual) para a categoria
  const monthlyAverage = (() => {
    if (monthlyData.length <= 1) return 0;
    // Usar apenas os primeiros 5 meses (excluindo o último que é o mês atual)
    const previousMonths = monthlyData.slice(0, -1);
    return (
      previousMonths.reduce((sum, val) => sum + val.total, 0) /
      previousMonths.length
    );
  })();

  // Total do mês selecionado para a categoria
  const monthTotal = (() => {
    if (!categoryName || !aggregatedData || monthIndex < 0) return 0;

    const monthData = aggregatedData.categoriesByMonth[monthIndex];
    if (!monthData) return 0;

    const categoryData = monthData.categories.find(
      c => c.name === categoryName
    );
    return categoryData?.value || 0;
  })();

  // Filtrar transações do mês selecionado
  const monthYear = (() => {
    const today = new Date();
    const targetMonth = subMonths(today, 5 - monthIndex);
    return format(startOfMonth(targetMonth), "yyyy-MM");
  })();

  const transactionsForMonth = (transactionsQuery.data || []).filter(t => {
    const transactionDate =
      typeof t.transactionDateTime === "string"
        ? new Date(t.transactionDateTime)
        : t.transactionDateTime;
    return format(transactionDate, "yyyy-MM") === monthYear;
  });

  return {
    transactions: transactionsForMonth,
    isLoading: transactionsQuery.isLoading,
    error: transactionsQuery.error as Error | null,
    monthlyAverage,
    monthTotal,
    monthlyData, // Dados para o gráfico
  };
}
