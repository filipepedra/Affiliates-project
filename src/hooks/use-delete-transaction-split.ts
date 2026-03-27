import { useMutation, useQueryClient } from "@tanstack/react-query";
import { deleteTransactionSplit } from "@/lib/api";

export function useDeleteTransactionSplit() {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: deleteTransactionSplit,
    onSuccess: split => {
      queryClient.invalidateQueries({
        queryKey: ["transaction-splits-infinite"],
      });
      queryClient.invalidateQueries({ queryKey: ["transaction-split-ids"] });
      queryClient.invalidateQueries({
        queryKey: ["eligible-unified-transactions"],
      });
      queryClient.invalidateQueries({
        queryKey: ["transaction-splits-balances"],
      });
      queryClient.invalidateQueries({
        queryKey: ["transaction-split-checkpoint"],
      });
      queryClient.invalidateQueries({
        queryKey: ["checkpoint-history-feed", split.groupId],
      });
      queryClient.invalidateQueries({
        queryKey: [
          "group-eligible-add-item-expense-transactions",
          split.groupId,
        ],
      });
      queryClient.invalidateQueries({
        queryKey: ["eligible-split-settlement-pix", split.groupId],
      });
    },
  });

  return {
    deleteSplit: mutation.mutateAsync,
    isLoading: mutation.isPending,
    error: mutation.error,
  };
}
