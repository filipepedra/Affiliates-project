import { useQuery } from "@tanstack/react-query";
import { getTransactionSplitsSummary } from "@/lib/api";

export function useTransactionSplitsSummary(groupId: string | undefined) {
  const query = useQuery({
    queryKey: ["transaction-splits-summary", groupId],
    queryFn: () => {
      if (!groupId) {
        throw new Error("Grupo inválido");
      }
      return getTransactionSplitsSummary(groupId);
    },
    enabled: Boolean(groupId),
    staleTime: 60_000,
  });

  return {
    summary: query.data,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
