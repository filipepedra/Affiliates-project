import { useState } from "react";

interface GeminiResponse {
  success: boolean;
  response?: string;
  error?: string;
}

export function useGemini() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generateResponse = async (prompt: string): Promise<string> => {
    try {
      setIsLoading(true);
      setError(null);

      const res = await fetch("/api/teste-categorizador", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });

      const data: GeminiResponse = await res.json();

      if (data.success && data.response) {
        return data.response;
      } else {
        throw new Error(data.error || "Erro desconhecido");
      }
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Erro desconhecido";
      setError(errorMessage);
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const clearError = () => setError(null);

  return {
    generateResponse,
    isLoading,
    error,
    clearError,
  };
}
