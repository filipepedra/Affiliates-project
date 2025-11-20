import { useQuery } from "@tanstack/react-query";

export interface AdminInvestmentMonthlyData {
  month: string;
  label: string;
  invested: number;
  rescued: number;
  net: number;
}

export function useAdminInvestments(userId?: string) {
  return useQuery<AdminInvestmentMonthlyData[], Error>({
    queryKey: ["admin", "investments", userId ?? ""],
    enabled: !!userId,
    queryFn: async () => {
      if (!userId) {
        return [];
      }

      const response = await fetch(
        `/api/admin/investments?userId=${encodeURIComponent(userId)}`
      );

      if (!response.ok) {
        throw new Error("Não foi possível carregar os dados de investimentos");
      }

      const payload = (await response.json()) as {
        success: boolean;
        data: AdminInvestmentMonthlyData[];
        error?: string;
      };

      if (!payload.success) {
        throw new Error(payload.error || "Erro ao processar resposta");
      }

      return payload.data;
    },
    staleTime: 5 * 60 * 1000,
  });
}
