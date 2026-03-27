import { useQuery } from "@tanstack/react-query";

export interface AdminIncomeTransaction {
  id: string;
  transactionName: string;
  amount: number;
  transactionDateTime: string;
  category?: string | null;
}

export interface AdminIncomeBreakdownData {
  period: {
    start: string;
    end: string;
    label: string;
  };
  regularTransactions: AdminIncomeTransaction[];
  salaryTransactions: AdminIncomeTransaction[];
}

export function useAdminIncomeBreakdown(userId?: string) {
  return useQuery<AdminIncomeBreakdownData, Error>({
    queryKey: ["admin", "income-breakdown", userId ?? ""],
    enabled: !!userId,
    queryFn: async () => {
      const response = await fetch(
        `/api/admin/income-breakdown?userId=${encodeURIComponent(userId!)}`
      );

      if (!response.ok) {
        throw new Error("Não foi possível carregar as receitas");
      }

      const payload = (await response.json()) as {
        success: boolean;
        data: AdminIncomeBreakdownData;
        error?: string;
      };

      if (!payload.success) {
        throw new Error(payload.error || "Erro ao processar as receitas");
      }

      return payload.data;
    },
    staleTime: 5 * 60 * 1000,
  });
}
