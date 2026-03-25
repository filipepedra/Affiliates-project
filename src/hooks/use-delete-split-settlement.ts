import { useMutation, useQueryClient } from "@tanstack/react-query";
import { deleteSplitSettlement } from "@/lib/api";

export function useDeleteSplitSettlement() {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: deleteSplitSettlement,
    onSuccess: settlement => {
      queryClient.invalidateQueries({
        queryKey: ["group-split-settlements", settlement.groupId],
      });
      queryClient.invalidateQueries({
        queryKey: ["transaction-splits-infinite"],
      });
      queryClient.invalidateQueries({
        queryKey: ["transaction-splits-balances", settlement.groupId],
      });
      queryClient.invalidateQueries({
        queryKey: ["transaction-split-checkpoint", settlement.groupId],
      });
      queryClient.invalidateQueries({
        queryKey: ["checkpoint-history-feed", settlement.groupId],
      });
      queryClient.invalidateQueries({
        queryKey: ["eligible-split-settlement-pix", settlement.groupId],
      });
      queryClient.invalidateQueries({
        queryKey: ["eligible-unified-transactions"],
      });
      queryClient.invalidateQueries({
        queryKey: [
          "group-eligible-add-item-expense-transactions",
          settlement.groupId,
        ],
      });
      queryClient.invalidateQueries({
        queryKey: ["unified-transactions", "DEBITO"],
      });
      queryClient.invalidateQueries({
        queryKey: ["category-transactions", "DEBITO"],
      });
    },
  });

  return {
    deleteSettlement: mutation.mutateAsync,
    isLoading: mutation.isPending,
    error: mutation.error,
  };
}
