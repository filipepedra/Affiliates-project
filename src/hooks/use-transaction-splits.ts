import { useQuery } from "@tanstack/react-query";
import { getTransactionSplits } from "@/lib/api";

export function useTransactionSplits(groupId: string | undefined) {
  const query = useQuery({
    queryKey: ["transaction-splits", groupId],
    queryFn: () => {
      if (!groupId) {
        throw new Error("Grupo inválido");
      }
      return getTransactionSplits(groupId);
    },
    enabled: Boolean(groupId),
  });

  return {
    splits: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
