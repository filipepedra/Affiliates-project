import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { SerializedTransaction } from "@/lib/serializers/transaction";
import { createTransactionSplit } from "@/lib/api";
import type { CreateTransactionSplitPayload } from "@/lib/api";

export function useCreateTransactionSplit() {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: createTransactionSplit,
    onMutate: async payload => {
      if (payload.source === "manual") {
        return {
          previousSplitIds: [],
          previousEligible: [],
        };
      }

      await queryClient.cancelQueries({ queryKey: ["transaction-split-ids"] });
      await queryClient.cancelQueries({
        queryKey: ["eligible-unified-transactions"],
      });

      const previousSplitIds = queryClient.getQueriesData<Set<string>>({
        queryKey: ["transaction-split-ids"],
      });
      const previousEligible = queryClient.getQueriesData<
        SerializedTransaction[]
      >({
        queryKey: ["eligible-unified-transactions"],
      });

      queryClient.setQueriesData<Set<string>>(
        {
          queryKey: ["transaction-split-ids"],
          predicate: query =>
            query.queryKey[1] === payload.groupId && query.queryKey.length >= 2,
        },
        data => {
          const next = new Set(data ?? []);
          next.add(payload.unifiedTransactionId);
          return next;
        }
      );

      queryClient.setQueriesData<SerializedTransaction[]>(
        { queryKey: ["eligible-unified-transactions"] },
        data =>
          (data ?? []).filter(item => item.id !== payload.unifiedTransactionId)
      );

      return { previousSplitIds, previousEligible };
    },
    onError: (_error, _payload, context) => {
      context?.previousSplitIds.forEach(([queryKey, data]) => {
        queryClient.setQueryData(queryKey, data);
      });
      context?.previousEligible.forEach(([queryKey, data]) => {
        queryClient.setQueryData(queryKey, data);
      });
    },
    onSuccess: () => {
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
        queryKey: ["group-split-settlements"],
      });
      queryClient.invalidateQueries({
        queryKey: ["eligible-split-settlement-pix"],
      });
      queryClient.invalidateQueries({
        queryKey: ["group-eligible-add-item-expense-transactions"],
      });
    },
  });

  return {
    createSplit: (payload: CreateTransactionSplitPayload) =>
      mutation.mutateAsync(payload),
    isLoading: mutation.isPending,
    error: mutation.error,
  };
}
