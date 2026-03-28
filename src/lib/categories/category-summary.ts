import { normalizeCategoryForDisplay } from "@/lib/categories/category-display";

export type CategorySummaryItem = { name: string; value: number };

export type CategoryListItem = {
  name: string;
  value: number;
  percentage: number;
};

export function normalizeCategoryCollection(
  items: CategorySummaryItem[]
): CategorySummaryItem[] {
  const aggregated = new Map<string, number>();

  for (const item of items) {
    const normalizedName = normalizeCategoryForDisplay(item.name);
    const previousValue = aggregated.get(normalizedName) ?? 0;
    aggregated.set(normalizedName, previousValue + item.value);
  }

  return Array.from(aggregated.entries())
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);
}

export function addCategoryPercentages(
  items: CategorySummaryItem[],
  total?: number
): CategoryListItem[] {
  const normalizedTotal =
    typeof total === "number"
      ? total
      : items.reduce((sum, item) => sum + item.value, 0);

  return items.map(item => ({
    ...item,
    percentage:
      normalizedTotal > 0
        ? Math.round((item.value / normalizedTotal) * 100)
        : 0,
  }));
}
