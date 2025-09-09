import { useState, useEffect } from "react";
import { SerializedCreditCardTransaction } from "@/lib/serializers/credit-card-transaction";

interface LLMData {
  creditCardTransactions: SerializedCreditCardTransaction[];
  totalSpent: number;
  totalCredits: number;
  topMCCs: Array<{
    mcc: string;
    total: number;
    count: number;
  }>;
  filterDate: Date;
  filterDateFormatted: string;
  isLoading: boolean;
  error: string | null;
}

export function useLLMData() {
  const [data, setData] = useState<LLMData>({
    creditCardTransactions: [],
    totalSpent: 0,
    totalCredits: 0,
    topMCCs: [],
    filterDate: new Date(),
    filterDateFormatted: "",
    isLoading: true,
    error: null,
  });

  useEffect(() => {
    async function fetchLLMData() {
      try {
        setData(prev => ({ ...prev, isLoading: true, error: null }));

        const response = await fetch("/api/llm-data");

        if (!response.ok) {
          const errorData = await response.json();
          throw new Error(errorData.error || "Erro ao buscar dados");
        }

        const result = await response.json();

        setData({
          creditCardTransactions: result.creditCardTransactions,
          totalSpent: result.totalSpent,
          totalCredits: result.totalCredits,
          topMCCs: result.topMCCs,
          filterDate: new Date(result.filterDate),
          filterDateFormatted: result.filterDateFormatted,
          isLoading: false,
          error: null,
        });
      } catch (error) {
        console.error("Error fetching LLM data:", error);
        setData(prev => ({
          ...prev,
          isLoading: false,
          error: error instanceof Error ? error.message : "Erro desconhecido",
        }));
      }
    }

    fetchLLMData();
  }, []);

  return data;
}
