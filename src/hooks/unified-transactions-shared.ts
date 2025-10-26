import { useQuery } from "@tanstack/react-query";
import { format, startOfMonth, subMonths } from "date-fns";

export interface UnifiedTransactionData {
  monthlyTotals: Array<{ month: string; total: number }>;
  categoriesByMonth: Array<{
    month: string;
    categories: Array<{ name: string; value: number }>;
  }>;
  overallCategories: Array<{ name: string; value: number }>;
  totalTransactions: number;
}

export const EMPTY_UNIFIED_TRANSACTIONS_SUMMARY: UnifiedTransactionData = {
  monthlyTotals: [],
  categoriesByMonth: [],
  overallCategories: [],
  totalTransactions: 0,
};

interface UnifiedTransactionsQueryOptions {
  queryKey: unknown[];
  fetcher: () => Promise<UnifiedTransactionData>;
  enabled?: boolean;
}

export function useUnifiedTransactionsQuery({
  queryKey,
  fetcher,
  enabled = true,
}: UnifiedTransactionsQueryOptions) {
  return useQuery<UnifiedTransactionData, Error>({
    queryKey,
    queryFn: fetcher,
    enabled,
    staleTime: 5 * 60 * 1000,
    retry: 2,
  });
}

export function getMonthlyCategoryPercentages(
  data: UnifiedTransactionData | undefined,
  monthIndex: number
) {
  const monthData = data?.categoriesByMonth[monthIndex];
  const monthlyTotal = data?.monthlyTotals[monthIndex]?.total || 0;

  const categoriesWithPercentages =
    monthData?.categories.map(category => ({
      ...category,
      percentage:
        monthlyTotal > 0
          ? Math.round((category.value / monthlyTotal) * 100)
          : 0,
    })) || [];

  return { categoriesWithPercentages, monthlyTotal };
}

export function buildCategoryMonthlyData(
  aggregatedData: UnifiedTransactionData | undefined,
  categoryName: string | null
) {
  if (!categoryName || !aggregatedData) {
    return [] as Array<{ date: string; total: number }>;
  }

  return aggregatedData.categoriesByMonth.map(monthData => {
    const categoryData = monthData.categories.find(
      c => c.name === categoryName
    );
    return {
      date: monthData.month,
      total: categoryData?.value || 0,
    };
  });
}

export function calculateMonthlyAverage(monthlyData: Array<{ total: number }>) {
  if (monthlyData.length <= 1) {
    return 0;
  }

  const previousMonths = monthlyData.slice(0, -1);
  if (previousMonths.length === 0) {
    return 0;
  }

  return (
    previousMonths.reduce((sum, value) => sum + value.total, 0) /
    previousMonths.length
  );
}

export function getCategoryMonthTotal(
  aggregatedData: UnifiedTransactionData | undefined,
  categoryName: string | null,
  monthIndex: number
) {
  if (!categoryName || !aggregatedData || monthIndex < 0) {
    return 0;
  }

  const monthData = aggregatedData.categoriesByMonth[monthIndex];
  if (!monthData) {
    return 0;
  }

  const categoryData = monthData.categories.find(c => c.name === categoryName);

  return categoryData?.value || 0;
}

export function getMonthYearForIndex(monthIndex: number) {
  const today = new Date();
  const targetMonth = subMonths(today, 5 - monthIndex);
  return format(startOfMonth(targetMonth), "yyyy-MM");
}

export function filterTransactionsByMonth<T>(
  transactions: T[] | undefined,
  monthIndex: number,
  getDate: (transaction: T) => Date | string
) {
  if (!transactions?.length) {
    return [] as T[];
  }

  const monthYear = getMonthYearForIndex(monthIndex);

  return transactions.filter(transaction => {
    const dateOrString = getDate(transaction);
    const date =
      typeof dateOrString === "string" ? new Date(dateOrString) : dateOrString;
    return format(date, "yyyy-MM") === monthYear;
  });
}
