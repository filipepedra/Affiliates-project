import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getTransactions,
  syncTransactions,
  syncCurrentTransactions,
} from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { useState } from "react";
import { SerializedTransaction } from "@/lib/serializers/transaction";

export function useTransactions(accountId: string) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [syncingTransactions, setSyncingTransactions] = useState<Set<string>>(
    new Set(),
  );
  const [completedTransactions, setCompletedTransactions] = useState<
    Set<string>
  >(new Set());

  const getTransactionsQuery = useQuery({
    queryKey: ["transactions", accountId],
    queryFn: () => getTransactions(accountId),
  });

  const syncTransactionsMutation = useMutation({
    mutationFn: async () => {
      // Wait for transactions to be fetched if they haven't been yet
      if (!getTransactionsQuery.isFetched) {
        await getTransactionsQuery.refetch();
      }

      return syncTransactions(accountId);
    },
    onMutate: () => {
      setSyncingTransactions((prev) => new Set(prev).add(accountId));
      setCompletedTransactions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
    },
    onSettled: () => {
      setSyncingTransactions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
      setCompletedTransactions((prev) => new Set(prev).add(accountId));
    },
    onSuccess: ({ transactions: newTransactions }) => {
      queryClient.setQueryData(
        ["transactions", accountId],
        (oldData: SerializedTransaction[] | undefined) => {
          if (!oldData) return newTransactions;

          // Create a map of existing transactions by id for efficient lookup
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
    onError: (error: Error) => {
      console.error("Error syncing transactions", error);
      toast({
        title: "Error syncing transactions",
        description:
          error.message || "An error occurred while syncing transactions.",
        variant: "destructive",
      });
    },
  });

  const syncCurrentTransactionsMutation = useMutation({
    mutationFn: async () => {
      // Wait for transactions to be fetched if they haven't been yet
      if (!getTransactionsQuery.isFetched) {
        await getTransactionsQuery.refetch();
      }

      return syncCurrentTransactions(accountId);
    },
    onMutate: () => {
      setSyncingTransactions((prev) => new Set(prev).add(accountId));
      setCompletedTransactions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
    },
    onSettled: () => {
      setSyncingTransactions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
      setCompletedTransactions((prev) => new Set(prev).add(accountId));
    },
    onSuccess: ({ transactions: newTransactions }) => {
      queryClient.setQueryData(
        ["transactions", accountId],
        (oldData: SerializedTransaction[] | undefined) => {
          if (!oldData) return newTransactions;

          // Create a map of existing transactions by id for efficient lookup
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
    onError: (error: Error) => {
      console.error("Error syncing current transactions", error);
      toast({
        title: "Error syncing current transactions",
        description:
          error.message ||
          "An error occurred while syncing current transactions.",
        variant: "destructive",
      });
    },
  });

  return {
    transactions: getTransactionsQuery.data ?? [],
    isLoadingTransactions: getTransactionsQuery.isLoading,
    isFetchedTransactions: getTransactionsQuery.isFetched,
    errorTransactions: getTransactionsQuery.error,
    syncTransactions: syncTransactionsMutation.mutate,
    isSyncingTransactions: syncingTransactions.size > 0,
    syncingTransactions,
    completedTransactions,
    syncTransactionsError: syncTransactionsMutation.error,
    syncCurrentTransactions: syncCurrentTransactionsMutation.mutate,
    isSyncingCurrentTransactions: syncCurrentTransactionsMutation.isPending,
    syncCurrentTransactionsError: syncCurrentTransactionsMutation.error,
  };
}
