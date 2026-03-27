import {
  getCategoryFilterLabels,
  normalizeCategoryForDisplay,
} from "@/lib/categories/category-display";

describe("normalizeCategoryForDisplay", () => {
  it("maps null to Outros", () => {
    expect(normalizeCategoryForDisplay(null)).toBe("Outros");
  });

  it("maps undefined to Outros", () => {
    expect(normalizeCategoryForDisplay(undefined)).toBe("Outros");
  });

  it("maps all legacy aliases to canonical labels", () => {
    expect(normalizeCategoryForDisplay("Sem categoria")).toBe("Outros");
    expect(normalizeCategoryForDisplay("Tributos")).toBe("Taxas e tributos");
    expect(normalizeCategoryForDisplay("Reembolsos e estornos")).toBe(
      "Estornos e reembolsos"
    );
    expect(normalizeCategoryForDisplay("Alimentação")).toBe(
      "Restaurantes e bares"
    );
    expect(normalizeCategoryForDisplay("Café")).toBe("Restaurantes e bares");
    expect(normalizeCategoryForDisplay("Entretenimento")).toBe(
      "Lazer e cultura"
    );
    expect(normalizeCategoryForDisplay("Serviços")).toBe("Outros");
    expect(normalizeCategoryForDisplay("Vestuário")).toBe("Compras");
    expect(normalizeCategoryForDisplay("Viagem")).toBe("Viagens");
  });

  it("keeps canonical categories unchanged", () => {
    expect(normalizeCategoryForDisplay("Outros")).toBe("Outros");
    expect(normalizeCategoryForDisplay("Restaurantes e bares")).toBe(
      "Restaurantes e bares"
    );
    expect(normalizeCategoryForDisplay("Taxas e tributos")).toBe(
      "Taxas e tributos"
    );
    expect(normalizeCategoryForDisplay("Viagens")).toBe("Viagens");
  });
});

describe("getCategoryFilterLabels", () => {
  it("returns canonical category and aliases without duplicates", () => {
    expect(getCategoryFilterLabels("Restaurantes e bares")).toEqual(
      expect.arrayContaining(["Restaurantes e bares", "Alimentação", "Café"])
    );
  });

  it("includes legacy uncategorized labels for Outros", () => {
    expect(getCategoryFilterLabels("Outros")).toEqual(
      expect.arrayContaining(["Outros", "Sem categoria", "Serviços"])
    );
  });
});
