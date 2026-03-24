import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createSplitSettlement } from "@/lib/api";

export function useCreateSplitSettlement() {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: createSplitSettlement,
    onSuccess: (_, payload) => {
      queryClient.invalidateQueries({
        queryKey: ["group-split-settlements", payload.groupId],
      });
      queryClient.invalidateQueries({
        queryKey: ["transaction-splits-infinite"],
      });
      queryClient.invalidateQueries({
        queryKey: ["transaction-splits-balances", payload.groupId],
      });
      queryClient.invalidateQueries({
        queryKey: ["transaction-split-checkpoint", payload.groupId],
      });
      queryClient.invalidateQueries({
        queryKey: ["eligible-split-settlement-pix", payload.groupId],
      });
      queryClient.invalidateQueries({
        queryKey: ["eligible-unified-transactions"],
      });
      queryClient.invalidateQueries({
        queryKey: [
          "group-eligible-add-item-expense-transactions",
          payload.groupId,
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
    createSettlement: mutation.mutateAsync,
    isLoading: mutation.isPending,
    error: mutation.error,
  };
}
