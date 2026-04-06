import {
  getCategoryFilterLabels,
  normalizeCategoryForStorage,
  normalizeCategoryForDisplay,
} from "@/lib/categories/category-display";
import {
  UNCATEGORIZED_DISPLAY_LABEL,
  UNCATEGORIZED_INTERNAL,
} from "@/lib/constants/category-labels";

describe("normalizeCategoryForDisplay", () => {
  it("maps null to Outros", () => {
    expect(normalizeCategoryForDisplay(null)).toBe(UNCATEGORIZED_DISPLAY_LABEL);
  });

  it("maps undefined to Outros", () => {
    expect(normalizeCategoryForDisplay(undefined)).toBe(
      UNCATEGORIZED_DISPLAY_LABEL
    );
  });

  it("maps internal sentinel to Outros", () => {
    expect(normalizeCategoryForDisplay(UNCATEGORIZED_INTERNAL)).toBe(
      UNCATEGORIZED_DISPLAY_LABEL
    );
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

describe("normalizeCategoryForStorage", () => {
  it("maps nullish and legacy uncategorized labels to canonical Outros", () => {
    expect(normalizeCategoryForStorage(null)).toBe(UNCATEGORIZED_DISPLAY_LABEL);
    expect(normalizeCategoryForStorage(undefined)).toBe(
      UNCATEGORIZED_DISPLAY_LABEL
    );
    expect(normalizeCategoryForStorage("")).toBe(UNCATEGORIZED_DISPLAY_LABEL);
    expect(normalizeCategoryForStorage("Sem categoria")).toBe(
      UNCATEGORIZED_DISPLAY_LABEL
    );
    expect(normalizeCategoryForStorage("Serviços")).toBe(
      UNCATEGORIZED_DISPLAY_LABEL
    );
    expect(normalizeCategoryForStorage(UNCATEGORIZED_DISPLAY_LABEL)).toBe(
      UNCATEGORIZED_DISPLAY_LABEL
    );
    expect(normalizeCategoryForStorage(UNCATEGORIZED_INTERNAL)).toBe(
      UNCATEGORIZED_DISPLAY_LABEL
    );
  });
});

describe("getCategoryFilterLabels", () => {
  it("returns canonical category and aliases without duplicates", () => {
    expect(getCategoryFilterLabels("Restaurantes e bares")).toEqual(
      expect.arrayContaining(["Restaurantes e bares", "Alimentação", "Café"])
    );
  });

  it("returns strict canonical filter for Outros", () => {
    expect(getCategoryFilterLabels(UNCATEGORIZED_DISPLAY_LABEL)).toEqual([
      UNCATEGORIZED_DISPLAY_LABEL,
    ]);
  });
});
