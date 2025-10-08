import mccCodes from "@/data/mcc_codes.json";
import accountCreditCategoriesExamples from "@/data/account_credit_categories_examples.json";

interface MccCodeItem {
  mcc: string;
  combined_description?: string;
  edited_description?: string;
  usda_description?: string;
  irs_description?: string;
}

/**
 * Create MCC (Merchant Category Code) lookup map
 * Builds a map from MCC codes to their descriptions
 */
export function createMccMap(): { [key: string]: string } {
  const mccMap: { [key: string]: string } = {};
  (mccCodes as MccCodeItem[]).forEach((item: MccCodeItem) => {
    mccMap[item.mcc] =
      item.combined_description ||
      item.edited_description ||
      item.usda_description ||
      item.irs_description ||
      "";
  });
  return mccMap;
}

// Create the MCC map once at module level for reuse
export const MCC_MAP = createMccMap();

/**
 * Normalize text by removing accents and converting to lowercase
 * Used for consistent text comparison in categorization
 */
export function normalize(text: string): string {
  if (!text || typeof text !== "string") {
    return "";
  }

  // Remove acentos e normaliza
  const normalized = text
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, ""); // Remove diacríticos

  return normalized;
}

/**
 * Classify transaction by name using keyword matching
 * Returns category name or null if no match found
 */
export function classifyByTransactionName(
  transactionName: string
): string | null {
  const nameNorm = normalize(transactionName);

  // Estorno/Reembolso (incluindo "Crédito de" + algo)
  if (
    nameNorm.includes("estorno") ||
    nameNorm.includes("reembolso") ||
    nameNorm.startsWith("credito de")
  ) {
    return "Estorno ou reembolso";
  }

  // IOF = sempre Estorno (não Tributos)
  if (nameNorm.includes("iof")) {
    return "Estorno ou reembolso";
  }

  // Cashback
  if (
    nameNorm.includes("cashback") ||
    nameNorm.includes("pontos") ||
    nameNorm.includes("recompensa") ||
    nameNorm.includes("fidelidade")
  ) {
    return "Cashback ou programa de pontos";
  }

  return null;
}

/**
 * Format credit categories for LLM prompt
 * Creates a formatted list of categories with descriptions
 */
export function formatCreditCategoriesForPrompt(): string {
  return accountCreditCategoriesExamples
    .map(
      (cat: { name: string; description: string }) =>
        `- ${cat.name}: ${cat.description}`
    )
    .join("\n");
}
