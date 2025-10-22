import { useEffect, useState } from "react";
import { api } from "@/lib/api";

interface CategorizationStatus {
  isProcessing: boolean;
  uncategorizedCount: number;
}

export function useCategorizationStatus(enabled: boolean) {
  const [status, setStatus] = useState<CategorizationStatus | null>(null);
  const [isPolling, setIsPolling] = useState(false);

  useEffect(() => {
    if (!enabled) return;

    const pollStatus = async () => {
      try {
        const response = await api.get<CategorizationStatus>(
          "/unified-transactions/categorization-status"
        );
        setStatus(response.data);

        // Parar polling quando não houver mais transações
        if (!response.data.isProcessing) {
          setIsPolling(false);
        }
      } catch (error) {
        console.error("Erro ao verificar status de categorização:", error);
      }
    };

    setIsPolling(true);
    pollStatus(); // Primeira chamada imediata
    const intervalId = setInterval(pollStatus, 10000); // Poll a cada 10s

    return () => clearInterval(intervalId);
  }, [enabled]);

  return { status, isPolling };
}
