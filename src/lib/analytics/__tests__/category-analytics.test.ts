import { buildCategoryAnalytics } from "../category-analytics";
import { UnifiedTransactionData } from "@/hooks/unified-transactions-shared";

const baseSummary: UnifiedTransactionData = {
  monthlyTotals: [
    { month: "2024-01", total: 1000, label: "Jan" },
    { month: "2024-02", total: 1200, label: "Fev" },
  ],
  categoriesByMonth: [
    {
      month: "2024-01",
      label: "Jan",
      categories: [
        { name: "Restaurantes e bares", value: 300 },
        { name: "Transporte", value: 200 },
      ],
    },
    {
      month: "2024-02",
      label: "Fev",
      categories: [
        { name: "Restaurantes e bares", value: 400 },
        { name: "Transporte", value: 100 },
        { name: "Educação", value: 250 },
      ],
    },
  ],
  overallCategories: [
    { name: "Restaurantes e bares", value: 700 },
    { name: "Transporte", value: 300 },
    { name: "Educação", value: 250 },
  ],
  totalTransactions: 5,
};

describe("buildCategoryAnalytics", () => {
  it("retorna array vazio quando não há resumo", () => {
    expect(buildCategoryAnalytics(undefined)).toEqual([]);
    expect(
      buildCategoryAnalytics({ ...baseSummary, categoriesByMonth: [] })
    ).toEqual([]);
  });

  it("calcula métricas por categoria incluindo médias e participação", () => {
    const result = buildCategoryAnalytics(baseSummary);
    const food = result.find(item => item.name === "Restaurantes e bares");
    expect(food).toBeDefined();
    expect(food?.total).toBe(700);
    expect(food?.monthlyAverage).toBeCloseTo(350);
    expect(food?.currentMonthValue).toBe(400);
    expect(food?.historicalAverage).toBeCloseTo(300);
    expect(food?.absoluteChange).toBeCloseTo(100);
    expect(food?.percentageChange).toBeCloseTo((100 / 300) * 100);
    expect(food?.participation).toBeCloseTo((700 / 1250) * 100);
  });

  it("define percentageChange como null quando não há histórico", () => {
    const result = buildCategoryAnalytics(baseSummary);
    const education = result.find(item => item.name === "Educação");
    expect(education).toBeDefined();
    expect(education?.historicalAverage).toBe(0);
    expect(education?.percentageChange).toBeNull();
  });
});
