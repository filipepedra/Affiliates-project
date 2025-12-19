import { UnifiedTransactionData } from "@/hooks/unified-transactions-shared";

export interface CategoryAnalyticsRow {
  name: string;
  total: number;
  monthlyAverage: number;
  participation: number;
  currentMonthValue: number;
  historicalAverage: number;
  absoluteChange: number;
  percentageChange: number | null;
  monthlyValues: number[];
}

export function buildCategoryAnalytics(
  summary?: UnifiedTransactionData
): CategoryAnalyticsRow[] {
  if (!summary || summary.categoriesByMonth.length === 0) {
    return [];
  }

  const months = summary.categoriesByMonth.length;
  const categoryNames = new Set<string>();

  summary.categoriesByMonth.forEach(month => {
    month.categories.forEach(category => {
      categoryNames.add(category.name);
    });
  });

  const totalsByCategory: Record<string, number[]> = {};
  categoryNames.forEach(name => {
    totalsByCategory[name] = Array.from({ length: months }, () => 0);
  });

  summary.categoriesByMonth.forEach((month, index) => {
    month.categories.forEach(category => {
      totalsByCategory[category.name][index] = category.value;
    });
  });

  const overallTotal = summary.overallCategories.reduce(
    (sum, category) => sum + category.value,
    0
  );

  return Array.from(categoryNames).map<CategoryAnalyticsRow>(name => {
    const series = totalsByCategory[name] ?? [];
    const total = series.reduce((sum, value) => sum + value, 0);
    const monthlyAverage = months ? total / months : 0;
    const currentMonthValue = series[months - 1] ?? 0;
    const historicalValues = months > 1 ? series.slice(0, -1) : [];
    const historicalAverage = historicalValues.length
      ? historicalValues.reduce((sum, value) => sum + value, 0) /
        historicalValues.length
      : 0;
    const absoluteChange = currentMonthValue - historicalAverage;
    const percentageChange = historicalAverage
      ? (absoluteChange / historicalAverage) * 100
      : null;

    return {
      name,
      total,
      monthlyAverage,
      participation: overallTotal ? (total / overallTotal) * 100 : 0,
      currentMonthValue,
      historicalAverage,
      absoluteChange,
      percentageChange,
      monthlyValues: series,
    };
  });
}
