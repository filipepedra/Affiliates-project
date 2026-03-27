import {
  addCategoryPercentages,
  normalizeCategoryCollection,
} from "@/lib/categories/category-summary";

describe("normalizeCategoryCollection", () => {
  it("merges aliases into canonical categories", () => {
    const result = normalizeCategoryCollection([
      { name: "Café", value: 100 },
      { name: "Alimentação", value: 200 },
      { name: "Mercado", value: 50 },
    ]);

    expect(result).toEqual([
      { name: "Restaurantes e bares", value: 300 },
      { name: "Mercado", value: 50 },
    ]);
  });

  it("maps uncategorized aliases to Outros", () => {
    const result = normalizeCategoryCollection([
      { name: "Sem categoria", value: 30 },
      { name: "Serviços", value: 20 },
      { name: "Outros", value: 10 },
    ]);

    expect(result).toEqual([{ name: "Outros", value: 60 }]);
  });
});

describe("addCategoryPercentages", () => {
  it("calculates percentages from normalized totals", () => {
    const result = addCategoryPercentages([
      { name: "Restaurantes e bares", value: 300 },
      { name: "Mercado", value: 50 },
    ]);

    expect(result).toEqual([
      { name: "Restaurantes e bares", value: 300, percentage: 86 },
      { name: "Mercado", value: 50, percentage: 14 },
    ]);
  });

  it("supports explicit total override", () => {
    const result = addCategoryPercentages(
      [{ name: "Outros", value: 10 }],
      50
    );

    expect(result).toEqual([{ name: "Outros", value: 10, percentage: 20 }]);
  });
});
