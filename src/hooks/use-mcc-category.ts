import { useState, useEffect, useMemo } from "react";
import {
  getCategoryByMCC,
  getCategoriesByMCCs,
  MCCMapping,
} from "@/lib/mcc-mapping";
import { UNCATEGORIZED_LABEL } from "@/lib/constants/category-labels";

/**
 * Hook para buscar categoria de um único código MCC
 */
export const useMCCCategory = (mccCode: string | null) => {
  const [category, setCategory] = useState<MCCMapping | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mccCode) {
      setCategory(null);
      setLoading(false);
      setError(null);
      return;
    }

    const fetchCategory = async () => {
      setLoading(true);
      setError(null);

      try {
        const result = await getCategoryByMCC(mccCode);
        setCategory(result);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Erro desconhecido");
        setCategory(null);
      } finally {
        setLoading(false);
      }
    };

    fetchCategory();
  }, [mccCode]);

  return { category, loading, error };
};

/**
 * Hook para buscar categorias de múltiplos códigos MCC
 */
export const useMCCCategories = (mccCodes: string[]) => {
  const [categories, setCategories] = useState<Record<string, MCCMapping>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mccCodesKey = useMemo(() => mccCodes.join(","), [mccCodes]);
  const mccCodesList = useMemo(
    () => (mccCodesKey.length > 0 ? mccCodesKey.split(",") : []),
    [mccCodesKey]
  );

  useEffect(() => {
    if (mccCodesList.length === 0) {
      setCategories({});
      setLoading(false);
      setError(null);
      return;
    }

    const fetchCategories = async () => {
      setLoading(true);
      setError(null);

      try {
        const result = await getCategoriesByMCCs(mccCodesList);
        setCategories(result);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Erro desconhecido");
        setCategories({});
      } finally {
        setLoading(false);
      }
    };

    fetchCategories();
  }, [mccCodesList]);

  return { categories, loading, error };
};

/**
 * Hook para buscar categoria com fallback
 */
export const useMCCCategoryWithFallback = (
  mccCode: string | null,
  fallbackCategory: string = UNCATEGORIZED_LABEL
) => {
  const { category, loading, error } = useMCCCategory(mccCode);

  const finalCategory = category?.category || fallbackCategory;
  const confidence = category?.confidence || 0.1;
  const source = category ? "mcc" : "fallback";

  return {
    category: finalCategory,
    confidence,
    source,
    description: category?.description || "",
    reasoning: category?.reasoning || "",
    verified: category?.verified || false,
    loading,
    error,
  };
};
