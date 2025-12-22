import { useMutation, useQueryClient } from "@tanstack/react-query";
import { deleteTransactionSplit } from "@/lib/api";

export function useDeleteTransactionSplit() {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: deleteTransactionSplit,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["transaction-splits"] });
      queryClient.invalidateQueries({
        queryKey: ["eligible-unified-transactions"],
      });
    },
  });

  return {
    deleteSplit: mutation.mutateAsync,
    isLoading: mutation.isPending,
    error: mutation.error,
  };
}
