import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  syncAccounts,
  getAccounts,
  syncAccountBalance,
  type SyncAccountBalanceResponse,
} from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { useState } from "react";
import { SerializedAccount } from "@/lib/serializers/account";

export function useAccounts() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [syncingAccounts, setSyncingAccounts] = useState<Set<string>>(
    new Set(),
  );
  const [completedAccounts, setCompletedAccounts] = useState<Set<string>>(
    new Set(),
  );

  const getAccountsQuery = useQuery({
    queryKey: ["accounts"],
    queryFn: getAccounts,
  });

  const syncAccountsMutation = useMutation({
    mutationFn: async (consentId: string) => {
      // Wait for accounts to be fetched if they haven't been yet
      if (!getAccountsQuery.isFetched) {
        await getAccountsQuery.refetch();
      }

      // Check if there are any accounts with this consentId
      const existingAccounts = getAccountsQuery.data?.filter(
        (account) => account.consentId === consentId,
      );

      if (existingAccounts && existingAccounts.length > 0) {
        // If accounts are already synced, update balances for all instances
        const updatedAccounts = await Promise.all(
          existingAccounts.map(async (account) => {
            const { account: updatedAccount } = await syncAccountBalance(
              account.accountId,
            );
            return updatedAccount;
          }),
        );

        return {
          accounts: updatedAccounts,
          message: "Saldos das contas atualizados",
          updatedCount: updatedAccounts.length,
          failedToUpdateCount: 0,
        };
      }

      return syncAccounts(consentId);
    },
    onMutate: (consentId) => {
      setSyncingAccounts((prev) => new Set(prev).add(consentId));
      setCompletedAccounts((prev) => {
        const newSet = new Set(prev);
        newSet.delete(consentId);
        return newSet;
      });
    },
    onSettled: (_, __, consentId) => {
      setSyncingAccounts((prev) => {
        const newSet = new Set(prev);
        newSet.delete(consentId);
        return newSet;
      });
      setCompletedAccounts((prev) => new Set(prev).add(consentId));
    },
    onSuccess: ({ accounts: newAccounts }) => {
      queryClient.setQueryData(
        ["accounts"],
        (oldData: SerializedAccount[] | undefined) => {
          if (!oldData) return newAccounts;

          // Create a map of existing accounts by accountId for efficient lookup
          const existingAccountsMap = new Map(
            oldData.map((account) => [account.accountId, account]),
          );

          // Update or add new accounts
          newAccounts.forEach((account) => {
            existingAccountsMap.set(account.accountId, account);
          });

          return Array.from(existingAccountsMap.values());
        },
      );
    },
    onError: (error: Error) => {
      console.error("Erro ao sincronizar contas", error);
    },
  });

  const syncAccountBalanceMutation = useMutation<
    SyncAccountBalanceResponse,
    Error,
    string
  >({
    mutationFn: syncAccountBalance,
    onSuccess: ({ account }) => {
      queryClient.setQueryData(
        ["accounts"],
        (oldData: SerializedAccount[] | undefined) => {
          if (!oldData) return [account];
          return oldData.map((acc) =>
            acc.accountId === account.accountId ? account : acc,
          );
        },
      );
    },
    onError: (error: Error, accountId: string) => {
      const account = getAccountsQuery.data?.find(
        (acc) => acc.accountId === accountId,
      );
      toast({
        title: "Erro ao atualizar saldo",
        description: `Erro ao atualizar saldo da conta ${
          account?.brandName || accountId
        }: ${error.message || "Ocorreu um erro ao atualizar o saldo."}`,
        variant: "destructive",
      });
    },
  });

  return {
    accounts: getAccountsQuery.data ?? [],
    isLoadingAccounts: getAccountsQuery.isLoading,
    isFetchedAccounts: getAccountsQuery.isFetched,
    errorAccounts: getAccountsQuery.error,
    syncAccounts: syncAccountsMutation.mutate,
    isSyncingAccounts: syncingAccounts.size > 0,
    syncingAccounts,
    completedAccounts,
    syncAccountsError: syncAccountsMutation.error,
    syncAccountBalance: syncAccountBalanceMutation.mutate,
    isSyncingBalance: syncAccountBalanceMutation.isPending,
    syncBalanceError: syncAccountBalanceMutation.error,
  };
}
