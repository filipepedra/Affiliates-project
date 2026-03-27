import { UNCATEGORIZED_LABEL } from "@/lib/constants/category-labels";

const CATEGORY_DISPLAY_ALIASES: Record<string, string> = {
  "Sem categoria": UNCATEGORIZED_LABEL,
  Tributos: "Taxas e tributos",
  "Reembolsos e estornos": "Estornos e reembolsos",
  Alimentação: "Restaurantes e bares",
  Café: "Restaurantes e bares",
  Entretenimento: "Lazer e cultura",
  Serviços: UNCATEGORIZED_LABEL,
  Vestuário: "Compras",
  Viagem: "Viagens",
};

const CANONICAL_CATEGORY_TO_ALIASES = Object.entries(
  CATEGORY_DISPLAY_ALIASES
).reduce<Record<string, string[]>>((acc, [rawLabel, canonicalLabel]) => {
  if (!acc[canonicalLabel]) {
    acc[canonicalLabel] = [];
  }
  acc[canonicalLabel].push(rawLabel);
  return acc;
}, {});

export function normalizeCategoryForDisplay(
  category: string | null | undefined
): string {
  if (category === null || category === undefined) {
    return UNCATEGORIZED_LABEL;
  }

  return CATEGORY_DISPLAY_ALIASES[category] ?? category;
}

export function getCategoryFilterLabels(category: string): string[] {
  const canonicalCategory = normalizeCategoryForDisplay(category);
  const aliases = CANONICAL_CATEGORY_TO_ALIASES[canonicalCategory] ?? [];
  return Array.from(new Set([canonicalCategory, ...aliases]));
}
