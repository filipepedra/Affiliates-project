import {
  UNCATEGORIZED_DISPLAY_LABEL,
  UNCATEGORIZED_INTERNAL,
} from "@/lib/constants/category-labels";

const CATEGORY_DISPLAY_ALIASES: Record<string, string> = {
  [UNCATEGORIZED_INTERNAL]: UNCATEGORIZED_DISPLAY_LABEL,
  "Sem categoria": UNCATEGORIZED_DISPLAY_LABEL,
  Tributos: "Taxas e tributos",
  "Reembolsos e estornos": "Estornos e reembolsos",
  Alimentação: "Restaurantes e bares",
  Café: "Restaurantes e bares",
  Entretenimento: "Lazer e cultura",
  Serviços: UNCATEGORIZED_DISPLAY_LABEL,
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

export class CategoryNormalizationContractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CategoryNormalizationContractError";
  }
}

export function normalizeCategoryForStorage(
  category: string | null | undefined
): string {
  if (category === null || category === undefined) {
    return UNCATEGORIZED_INTERNAL;
  }

  const normalizedCategory = category.trim();
  if (normalizedCategory.length === 0) {
    return UNCATEGORIZED_INTERNAL;
  }

  if (
    normalizedCategory === UNCATEGORIZED_INTERNAL ||
    normalizedCategory === UNCATEGORIZED_DISPLAY_LABEL ||
    normalizedCategory === "Sem categoria" ||
    normalizedCategory === "Serviços"
  ) {
    return UNCATEGORIZED_INTERNAL;
  }

  const canonicalCategory =
    CATEGORY_DISPLAY_ALIASES[normalizedCategory] ?? normalizedCategory;

  return canonicalCategory === UNCATEGORIZED_DISPLAY_LABEL
    ? UNCATEGORIZED_INTERNAL
    : canonicalCategory;
}

export function normalizeCategoryForDisplay(
  category: string | null | undefined
): string {
  if (category === null || category === undefined) {
    return UNCATEGORIZED_DISPLAY_LABEL;
  }

  const normalizedCategory = category.trim();
  if (normalizedCategory.length === 0) {
    return UNCATEGORIZED_DISPLAY_LABEL;
  }

  const displayCategory =
    CATEGORY_DISPLAY_ALIASES[normalizedCategory] ??
    (normalizedCategory === UNCATEGORIZED_INTERNAL
      ? UNCATEGORIZED_DISPLAY_LABEL
      : normalizedCategory);

  if (displayCategory === UNCATEGORIZED_INTERNAL) {
    throw new CategoryNormalizationContractError(
      "Internal uncategorized sentinel leaked into display normalization output."
    );
  }

  return displayCategory;
}

export function getCategoryFilterLabels(category: string): string[] {
  const canonicalCategory = normalizeCategoryForDisplay(category);
  const aliases = CANONICAL_CATEGORY_TO_ALIASES[canonicalCategory] ?? [];
  if (canonicalCategory === UNCATEGORIZED_DISPLAY_LABEL) {
    return Array.from(
      new Set([canonicalCategory, UNCATEGORIZED_INTERNAL, ...aliases])
    );
  }

  return Array.from(new Set([canonicalCategory, ...aliases]));
}
