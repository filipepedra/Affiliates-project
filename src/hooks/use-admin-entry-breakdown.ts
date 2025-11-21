import { useQuery } from "@tanstack/react-query";

export interface AdminEntryTransaction {
  id: string;
  transactionName: string;
  amount: number;
  transactionDateTime: string;
  category?: string | null;
}

export interface AdminEntryBreakdownData {
  period: {
    start: string;
    end: string;
    label: string;
  };
  regularTransactions: AdminEntryTransaction[];
  salaryTransactions: AdminEntryTransaction[];
}

export function useAdminEntryBreakdown(userId?: string) {
  return useQuery<AdminEntryBreakdownData, Error>({
    queryKey: ["admin", "entry-breakdown", userId ?? ""],
    enabled: !!userId,
    queryFn: async () => {
      if (!userId) {
        throw new Error("Usuário não informado");
      }

      const response = await fetch(
        `/api/admin/entry-breakdown?userId=${encodeURIComponent(userId)}`
      );

      if (!response.ok) {
        throw new Error("Não foi possível carregar as entradas");
      }

      const payload = (await response.json()) as {
        success: boolean;
        data: AdminEntryBreakdownData;
        error?: string;
      };

      if (!payload.success) {
        throw new Error(payload.error || "Erro ao processar as entradas");
      }

      return payload.data;
    },
    staleTime: 5 * 60 * 1000,
  });
}
