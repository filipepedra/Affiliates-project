import {
  syncCurrentTransactions,
  syncTransactions as syncTransactionsApi,
} from "@/lib/api";
import { SerializedAccount } from "@/lib/serializers";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { differenceInDays, differenceInSeconds } from "date-fns";
import { useCallback, useState } from "react";

export function useSyncTransactions() {
  const queryClient = useQueryClient();
  const [syncingTransactions, setSyncingTransactions] = useState<Set<string>>(
    new Set(),
  );
  const [completedTransactions, setCompletedTransactions] = useState<
    Set<string>
  >(new Set());
  const [lastSyncTimes, setLastSyncTimes] = useState<Map<string, Date>>(
    new Map(),
  );

  const syncTransactionsMutation = useMutation({
    mutationFn: syncTransactionsApi,
    onMutate: (accountId: string) => {
      setSyncingTransactions((prev) => new Set(prev).add(accountId));
      setCompletedTransactions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
    },
    onSettled: (_data, _error, accountId) => {
      setSyncingTransactions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
      setCompletedTransactions((prev) => new Set(prev).add(accountId));
    },
    onSuccess: (_data, accountId: string) => {
      queryClient.invalidateQueries({ queryKey: ["transactions", accountId] });

      // Update the account's lastTransactionUpdate field
      queryClient.setQueryData(
        ["accounts"],
        (oldData: SerializedAccount[] | undefined) => {
          if (!oldData) return oldData;
          return oldData.map((account) =>
            account.id === accountId
              ? { ...account, lastTransactionUpdate: new Date() }
              : account,
          );
        },
      );
    },
    onError: (error: Error, accountId: string) => {
      console.error(
        `Error syncing transactions for account ${accountId}:`,
        error,
      );
    },
  });

  const syncCurrentTransactionsMutation = useMutation({
    mutationFn: syncCurrentTransactions,
    onMutate: (accountId: string) => {
      setSyncingTransactions((prev) => new Set(prev).add(accountId));
      setCompletedTransactions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
    },
    onSettled: (_data, _error, accountId) => {
      setSyncingTransactions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
      setCompletedTransactions((prev) => new Set(prev).add(accountId));
    },
    onSuccess: (_data, accountId: string) => {
      queryClient.invalidateQueries({ queryKey: ["transactions", accountId] });

      // Update the account's lastTransactionUpdate field
      queryClient.setQueryData(
        ["accounts"],
        (oldData: SerializedAccount[] | undefined) => {
          if (!oldData) return oldData;
          return oldData.map((account) =>
            account.id === accountId
              ? { ...account, lastTransactionUpdate: new Date() }
              : account,
          );
        },
      );
    },
    onError: (error: Error, accountId: string) => {
      console.error(
        `Error syncing current transactions for account ${accountId}:`,
        error,
      );
    },
  });

  const syncTransactions = useCallback(
    async (account: SerializedAccount) => {
      // Check if we're already syncing this account
      if (syncingTransactions.has(account.id)) {
        console.log("Already syncing transactions for account", account.id);
        return;
      }

      // Check rate limiting for this specific account
      const lastSyncTime = lastSyncTimes.get(account.id);
      if (lastSyncTime) {
        const secondsSinceLastSync = differenceInSeconds(
          new Date(),
          lastSyncTime,
        );
        if (secondsSinceLastSync < 30) {
          console.log(
            "Rate limit: Please wait before syncing account",
            account.id,
            "again",
          );
          return;
        }
      }

      const daysSinceLastUpdate = account.lastTransactionUpdate
        ? differenceInDays(new Date(), account.lastTransactionUpdate)
        : Infinity;

      // Update last sync time for this account
      setLastSyncTimes((prev) => {
        const newMap = new Map(prev);
        newMap.set(account.id, new Date());
        return newMap;
      });

      if (daysSinceLastUpdate > 7) {
        console.log("Syncing transactions for account", account.id);
        return syncTransactionsMutation.mutateAsync(account.id);
      } else {
        console.log("Syncing current transactions for account", account.id);
        return syncCurrentTransactionsMutation.mutateAsync(account.id);
      }
    },
    [
      syncCurrentTransactionsMutation,
      syncTransactionsMutation,
      syncingTransactions,
      lastSyncTimes,
    ],
  );

  return {
    syncTransactions,
    isSyncingTransactions: syncingTransactions.size > 0,
    syncingTransactions,
    completedTransactions,
    resetSyncingTransactions: () => {
      setSyncingTransactions(new Set());
      setCompletedTransactions(new Set());
    },
  };
}
