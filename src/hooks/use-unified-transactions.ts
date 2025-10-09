import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import { normalizeCategoryName } from "@/lib/category-mapping";

export interface UnifiedTransactionData {
  monthlyTotals: Array<{ month: string; total: number }>;
  categoriesByMonth: Array<{
    month: string;
    categories: Array<{ name: string; value: number }>;
  }>;
  overallCategories: Array<{ name: string; value: number }>;
  totalTransactions: number;
}

interface ApiResponse {
  success: boolean;
  data: UnifiedTransactionData;
  error?: string;
}

export function useUnifiedTransactions(type: "expenses" | "income") {
  const creditDebitType = type === "expenses" ? "DEBITO" : "CREDITO";

  return useQuery({
    queryKey: ["unified-transactions", creditDebitType],
    queryFn: async (): Promise<UnifiedTransactionData> => {
      const response = await axios.get<ApiResponse>(
        `/api/unified-transactions?type=${creditDebitType}`
      );

      if (!response.data.success) {
        throw new Error(response.data.error || "Erro ao buscar transações");
      }

      // Normalizar nomes de categorias
      const normalizedData = {
        ...response.data.data,
        categoriesByMonth: response.data.data.categoriesByMonth.map(
          monthData => ({
            ...monthData,
            categories: monthData.categories.map(category => ({
              ...category,
              name: normalizeCategoryName(category.name),
            })),
          })
        ),
        overallCategories: response.data.data.overallCategories.map(
          category => ({
            ...category,
            name: normalizeCategoryName(category.name),
          })
        ),
      };

      return normalizedData;
    },
    staleTime: 5 * 60 * 1000, // 5 minutos
    retry: 2,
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

  const monthData = data?.categoriesByMonth[monthIndex];
  const monthlyTotal = data?.monthlyTotals[monthIndex]?.total || 0;

  // Calcular percentuais para as categorias do mês
  const categoriesWithPercentages =
    monthData?.categories.map(category => ({
      ...category,
      percentage:
        monthlyTotal > 0
          ? Math.round((category.value / monthlyTotal) * 100)
          : 0,
    })) || [];

  return {
    ...rest,
    data: categoriesWithPercentages,
    monthlyTotal,
  };
}
