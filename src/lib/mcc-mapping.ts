import {
  EXPENSE_CATEGORIES,
  isValidExpenseCategory,
} from "./constants/expense-categories";
import type {
  ExpenseCategory,
  MCCCategory,
} from "./constants/expense-categories";
import { normalizeCategoryForStorage } from "@/lib/categories/category-display";
import { UNCATEGORIZED_DISPLAY_LABEL } from "@/lib/constants/category-labels";

export interface MCCMapping {
  description: string;
  category: string;
  confidence: number;
  reasoning: string;
  verified: boolean;
}

// Re-export para backward compatibility
export { EXPENSE_CATEGORIES };
export type { ExpenseCategory, MCCCategory };
// Alias para compatibilidade
export const MCC_CATEGORIES = EXPENSE_CATEGORIES;

// Cache em memória para performance
let mccMappingsCache: Record<string, MCCMapping> | null = null;

/**
 * Carrega os mapeamentos MCC do arquivo JSON
 */
const loadMCCMappings = async (): Promise<Record<string, MCCMapping>> => {
  if (mccMappingsCache) {
    return mccMappingsCache;
  }

  try {
    // No ambiente do servidor (Node.js)
    if (typeof window === "undefined") {
      const fs = await import("fs");
      const path = await import("path");

      const mappingsPath = path.join(
        process.cwd(),
        "src/data/mcc-mappings.json"
      );

      if (fs.existsSync(mappingsPath)) {
        const data = fs.readFileSync(mappingsPath, "utf-8");
        mccMappingsCache = JSON.parse(data);
        return mccMappingsCache || {};
      }
    } else {
      // No ambiente do cliente (browser)
      const response = await fetch("/api/mcc-mappings");
      if (response.ok) {
        mccMappingsCache = await response.json();
        return mccMappingsCache || {};
      }
    }

    console.warn("MCC mappings file not found");
    return {};
  } catch (error) {
    console.error("Error loading MCC mappings:", error);
    return {};
  }
};

/**
 * Busca a categoria de um código MCC específico
 */
export const getCategoryByMCC = async (
  mccCode: string
): Promise<MCCMapping | null> => {
  const mappings = await loadMCCMappings();
  return mappings[mccCode] || null;
};

/**
 * Busca categorias para múltiplos códigos MCC
 */
export const getCategoriesByMCCs = async (
  mccCodes: string[]
): Promise<Record<string, MCCMapping>> => {
  const mappings = await loadMCCMappings();
  const result: Record<string, MCCMapping> = {};

  mccCodes.forEach(code => {
    if (mappings[code]) {
      result[code] = mappings[code];
    }
  });

  return result;
};

/**
 * Retorna todos os mapeamentos MCC
 */
export const getAllMCCMappings = async (): Promise<
  Record<string, MCCMapping>
> => {
  return await loadMCCMappings();
};

/**
 * Busca mapeamentos por categoria
 */
export const getMappingsByCategory = async (
  category: MCCCategory
): Promise<Record<string, MCCMapping>> => {
  const mappings = await loadMCCMappings();

  return Object.fromEntries(
    Object.entries(mappings).filter(
      ([, mapping]) => mapping.category === category
    )
  );
};

/**
 * Busca mapeamentos não verificados
 */
export const getUnverifiedMappings = async (): Promise<
  Record<string, MCCMapping>
> => {
  const mappings = await loadMCCMappings();

  return Object.fromEntries(
    Object.entries(mappings).filter(([, mapping]) => !mapping.verified)
  );
};

/**
 * Busca mapeamentos com baixa confiança
 */
export const getLowConfidenceMappings = async (
  threshold: number = 0.7
): Promise<Record<string, MCCMapping>> => {
  const mappings = await loadMCCMappings();

  return Object.fromEntries(
    Object.entries(mappings).filter(
      ([, mapping]) => mapping.confidence < threshold
    )
  );
};

/**
 * Estatísticas dos mapeamentos
 */
export const getMCCMappingsStats = async () => {
  const mappings = await loadMCCMappings();
  const total = Object.keys(mappings).length;

  const byCategory = EXPENSE_CATEGORIES.reduce(
    (acc, category) => {
      acc[category] = Object.values(mappings).filter(
        m => m.category === category
      ).length;
      return acc;
    },
    {} as Record<ExpenseCategory, number>
  );

  const verified = Object.values(mappings).filter(m => m.verified).length;
  const unverified = total - verified;
  const lowConfidence = Object.values(mappings).filter(
    m => m.confidence < 0.7
  ).length;
  const highConfidence = total - lowConfidence;

  return {
    total,
    byCategory,
    verified,
    unverified,
    lowConfidence,
    highConfidence,
    averageConfidence:
      total > 0
        ? Object.values(mappings).reduce((sum, m) => sum + m.confidence, 0) /
          total
        : 0,
  };
};

/**
 * Função para usar em componentes React (versão síncrona)
 * Requer que os dados já tenham sido carregados
 */
export const getCategoryByMCCSync = (mccCode: string): MCCMapping | null => {
  if (!mccMappingsCache) {
    console.warn(
      "Mapeamentos MCC não carregados. Use getCategoryByMCC() primeiro."
    );
    return null;
  }

  return mccMappingsCache[mccCode] || null;
};

/**
 * Limpa o cache (útil para testes ou recarregamento)
 */
export const clearMCCMappingsCache = (): void => {
  mccMappingsCache = null;
};

/**
 * Valida se uma categoria é válida
 */
export const isValidMCCCategory = (
  category: string
): category is MCCCategory => {
  return isValidExpenseCategory(category);
};

/**
 * Função helper para categorizar transações
 */
export const categorizeTransaction = async (
  mccCode: string,
  fallbackCategory: string = UNCATEGORIZED_DISPLAY_LABEL
): Promise<{
  category: string;
  confidence: number;
  source: "mcc" | "fallback";
}> => {
  const mapping = await getCategoryByMCC(mccCode);

  if (mapping && isValidMCCCategory(mapping.category)) {
    return {
      category: normalizeCategoryForStorage(mapping.category),
      confidence: mapping.confidence,
      source: "mcc",
    };
  }

  return {
    category: normalizeCategoryForStorage(fallbackCategory),
    confidence: 0.1,
    source: "fallback",
  };
};
