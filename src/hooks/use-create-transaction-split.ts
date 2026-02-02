import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createTransactionSplit } from "@/lib/api";

export function useCreateTransactionSplit() {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: createTransactionSplit,
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["transaction-splits-infinite"],
      });
      queryClient.invalidateQueries({ queryKey: ["transaction-split-ids"] });
      queryClient.invalidateQueries({
        queryKey: ["eligible-unified-transactions"],
      });
    },
  });

  return {
    createSplit: mutation.mutateAsync,
    isLoading: mutation.isPending,
    error: mutation.error,
  };
}
