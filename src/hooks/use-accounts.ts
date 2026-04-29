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
import { differenceInSeconds } from "date-fns";

export function useAccounts() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [syncingAccounts, setSyncingAccounts] = useState<Set<string>>(
    new Set()
  );
  const [completedAccounts, setCompletedAccounts] = useState<Set<string>>(
    new Set()
  );
  const [lastSyncTimes, setLastSyncTimes] = useState<Map<string, Date>>(
    new Map()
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
        account => account.consentId === consentId
      );

      if (existingAccounts && existingAccounts.length > 0) {
        // If accounts are already synced, update balances for all instances
        const updatedAccounts = await Promise.all(
          existingAccounts.map(async account => {
            // Check rate limiting for this account
            const lastSyncTime = lastSyncTimes.get(account.id);
            if (lastSyncTime) {
              const secondsSinceLastSync = differenceInSeconds(
                new Date(),
                lastSyncTime
              );
              if (secondsSinceLastSync < 20) {
                console.log(
                  "Rate limit: Skipping balance sync for account",
                  account.id
                );
                return account;
              }
            }

            // Update last sync time for this account
            setLastSyncTimes(prev => {
              const newMap = new Map(prev);
              newMap.set(account.id, new Date());
              return newMap;
            });

            const { account: updatedAccount } = await syncAccountBalance(
              account.id
            );
            return updatedAccount;
          })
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
    onMutate: consentId => {
      setSyncingAccounts(prev => new Set(prev).add(consentId));
      setCompletedAccounts(prev => {
        const newSet = new Set(prev);
        newSet.delete(consentId);
        return newSet;
      });
    },
    onSettled: (_, __, consentId) => {
      setSyncingAccounts(prev => {
        const newSet = new Set(prev);
        newSet.delete(consentId);
        return newSet;
      });
      setCompletedAccounts(prev => new Set(prev).add(consentId));
    },
    onSuccess: ({ accounts: newAccounts }) => {
      queryClient.setQueryData(
        ["accounts"],
        (oldData: SerializedAccount[] | undefined) => {
          if (!oldData) return newAccounts;

          // Create a map of existing accounts by accountId for efficient lookup
          const existingAccountsMap = new Map(
            oldData.map(account => [account.id, account])
          );

          // Update or add new accounts
          newAccounts.forEach(account => {
            existingAccountsMap.set(account.id, account);
          });

          return Array.from(existingAccountsMap.values()).sort((a, b) => {
            const totalA =
              a.balance.available + (a.balance.automaticallyInvested ?? 0);
            const totalB =
              b.balance.available + (b.balance.automaticallyInvested ?? 0);
            return totalB - totalA;
          });
        }
      );
    },
    onError: (error: Error) => {
      console.error("Error syncing accounts", error);
    },
  });

  const syncAccountBalanceMutation = useMutation<
    SyncAccountBalanceResponse,
    Error,
    string
  >({
    mutationFn: async (accountId: string) => {
      // Check rate limiting for this account
      const lastSyncTime = lastSyncTimes.get(accountId);
      if (lastSyncTime) {
        const secondsSinceLastSync = differenceInSeconds(
          new Date(),
          lastSyncTime
        );
        if (secondsSinceLastSync < 20) {
          console.log(
            "Rate limit: Skipping balance sync for account",
            accountId
          );
          // Return the existing account data to maintain consistency
          const existingAccount = getAccountsQuery.data?.find(
            acc => acc.id === accountId
          );
          if (!existingAccount) {
            throw new Error("Conta não encontrada");
          }
          return {
            account: existingAccount,
            message: "Limite de taxa: usando dados da conta em cache",
          };
        }
      }

      // Update last sync time for this account
      setLastSyncTimes(prev => {
        const newMap = new Map(prev);
        newMap.set(accountId, new Date());
        return newMap;
      });

      return syncAccountBalance(accountId);
    },
    onSuccess: ({ account }) => {
      queryClient.setQueryData(
        ["accounts"],
        (oldData: SerializedAccount[] | undefined) => {
          if (!oldData) return [account];
          return oldData.map(acc => (acc.id === account.id ? account : acc));
        }
      );
    },
    onError: (error: Error, accountId: string) => {
      const account = getAccountsQuery.data?.find(acc => acc.id === accountId);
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
    syncAccountsAsync: syncAccountsMutation.mutateAsync,
    isSyncingAccounts: syncingAccounts.size > 0,
    syncingAccounts,
    completedAccounts,
    syncAccountsError: syncAccountsMutation.error,
    syncAccountBalance: syncAccountBalanceMutation.mutate,
    isSyncingBalance: syncAccountBalanceMutation.isPending,
    syncBalanceError: syncAccountBalanceMutation.error,
  };
}
