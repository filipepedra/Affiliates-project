import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  syncCreditCardTransactions,
  type SyncCreditCardTransactionsResponse,
} from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { SerializedCreditCardTransaction } from "@/lib/serializers/credit-card-transaction";

export function useSyncCreditCardTransactions() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const syncCreditCardTransactionsMutation = useMutation<
    SyncCreditCardTransactionsResponse,
    Error,
    { accountId: string; consentId: string }
  >({
    mutationFn: async ({ accountId, consentId }) => {
      return syncCreditCardTransactions(accountId, consentId);
    },
    onSuccess: ({ transactions: newTransactions }, { accountId }) => {
      queryClient.setQueryData(
        ["credit-card-transactions", accountId],
        (oldData: SerializedCreditCardTransaction[] | undefined) => {
          if (!oldData) return newTransactions;

          // Create a map of existing transactions by transactionId for efficient lookup
          const existingTransactionsMap = new Map(
            oldData.map((transaction) => [transaction.id, transaction]),
          );

          // Update or add new transactions
          newTransactions.forEach((transaction) => {
            existingTransactionsMap.set(transaction.id, transaction);
          });

          return Array.from(existingTransactionsMap.values());
        },
      );
    },
    onError: (error: Error, { accountId }) => {
      toast({
        title: "Erro ao sincronizar transações",
        description: `Erro ao sincronizar transações do cartão ${accountId}: ${
          error.message || "Ocorreu um erro ao sincronizar as transações."
        }`,
        variant: "destructive",
      });
    },
  });

  return {
    syncCreditCardTransactions: syncCreditCardTransactionsMutation.mutate,
    isSyncingCreditCardTransactions:
      syncCreditCardTransactionsMutation.isPending,
    syncCreditCardTransactionsError: syncCreditCardTransactionsMutation.error,
  };
}
