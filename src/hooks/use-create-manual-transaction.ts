import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  createManualTransaction as createManualTransactionRequest,
  type ManualTransactionCreatePayload,
} from "@/lib/api";

export function useCreateManualTransaction() {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: createManualTransactionRequest,
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["unified-transactions"],
      });
      queryClient.invalidateQueries({
        queryKey: ["category-transactions"],
      });
      queryClient.invalidateQueries({
        queryKey: ["eligible-unified-transactions"],
      });
      queryClient.invalidateQueries({
        queryKey: ["account-transactions"],
      });
      queryClient.invalidateQueries({
        queryKey: ["group-eligible-add-item-expense-transactions"],
      });
    },
  });

  return {
    createManualTransaction: (payload: ManualTransactionCreatePayload) =>
      mutation.mutateAsync(payload),
    isLoading: mutation.isPending,
    error: mutation.error,
  };
}
