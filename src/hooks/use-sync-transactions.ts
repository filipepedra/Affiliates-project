import {
  syncCurrentTransactions,
  syncTransactions as syncTransactionsApi,
} from "@/lib/api";
import { SerializedAccount } from "@/lib/serializers";
import { sync1year } from "@/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { differenceInDays, differenceInSeconds } from "date-fns";
import { useCallback, useState } from "react";

export function useSyncTransactions() {
  const queryClient = useQueryClient();
  const [syncingTransactions, setSyncingTransactions] = useState<Set<string>>(
    new Set()
  );
  const [completedTransactions, setCompletedTransactions] = useState<
    Set<string>
  >(new Set());
  const [lastSyncTimes, setLastSyncTimes] = useState<Map<string, Date>>(
    new Map()
  );
  const [syncLocks, setSyncLocks] = useState<Map<string, boolean>>(new Map());

  const acquireLock = useCallback(
    (accountId: string) => {
      setSyncLocks(prev => {
        if (prev.get(accountId)) {
          return prev; // Lock already acquired
        }
        const newMap = new Map(prev);
        newMap.set(accountId, true);
        return newMap;
      });
      return !syncLocks.get(accountId); // Return true if we acquired the lock
    },
    [syncLocks]
  );

  const releaseLock = useCallback((accountId: string) => {
    setSyncLocks(prev => {
      const newMap = new Map(prev);
      newMap.delete(accountId);
      return newMap;
    });
  }, []);

  const syncInitialTransactions1YearMutation = useMutation({
    mutationFn: async (accountId: string) => {
      if (!acquireLock(accountId)) {
        console.error(
          `Another sync is already in progress for account ${accountId}. Skipping...`
        );
        return;
      }

      try {
        await sync1year(accountId, syncTransactionsApi, "account");
      } catch (error) {
        console.error(
          `❌ Error during 1-year sync for account ${accountId}:`,
          error
        );
        throw error;
      } finally {
        releaseLock(accountId);
        console.log(`🔓 Released lock for account ${accountId}`);
      }
    },
    onMutate: (accountId: string) => {
      setSyncingTransactions(prev => new Set(prev).add(accountId));
      setCompletedTransactions(prev => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
    },
    onSettled: (_data, _error, accountId) => {
      setSyncingTransactions(prev => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
      setCompletedTransactions(prev => new Set(prev).add(accountId));
    },
    onSuccess: (_data, accountId: string) => {
      queryClient.invalidateQueries({ queryKey: ["transactions", accountId] });

      // Optimistically update the account's lastTransactionSync field
      queryClient.setQueryData(
        ["accounts"],
        (oldData: SerializedAccount[] | undefined) => {
          if (!oldData) return oldData;
          return oldData.map(account =>
            account.id === accountId
              ? { ...account, lastTransactionSync: new Date() }
              : account
          );
        }
      );
    },
    onError: (error: Error, accountId: string) => {
      console.error(
        `Error syncing transactions for account ${accountId}:`,
        error
      );
    },
  });

  const syncTransactionsMutation = useMutation({
    mutationFn: (accountId: string) => syncTransactionsApi(accountId),
    onMutate: (accountId: string) => {
      setSyncingTransactions(prev => new Set(prev).add(accountId));
      setCompletedTransactions(prev => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
    },
    onSettled: (_data, _error, accountId) => {
      setSyncingTransactions(prev => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
      setCompletedTransactions(prev => new Set(prev).add(accountId));
    },
    onSuccess: (_data, accountId: string) => {
      queryClient.invalidateQueries({ queryKey: ["transactions", accountId] });

      // Optimistically update the account's lastTransactionSync field
      queryClient.setQueryData(
        ["accounts"],
        (oldData: SerializedAccount[] | undefined) => {
          if (!oldData) return oldData;
          return oldData.map(account =>
            account.id === accountId
              ? { ...account, lastTransactionSync: new Date() }
              : account
          );
        }
      );
    },
    onError: (error: Error, accountId: string) => {
      console.error(
        `Error syncing transactions for account ${accountId}:`,
        error
      );
    },
  });

  const syncCurrentTransactionsMutation = useMutation({
    mutationFn: syncCurrentTransactions,
    onMutate: (accountId: string) => {
      setSyncingTransactions(prev => new Set(prev).add(accountId));
      setCompletedTransactions(prev => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
    },
    onSettled: (_data, _error, accountId) => {
      setSyncingTransactions(prev => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
      setCompletedTransactions(prev => new Set(prev).add(accountId));
    },
    onSuccess: (_data, accountId: string) => {
      queryClient.invalidateQueries({ queryKey: ["transactions", accountId] });

      // Optimistically update the account's lastTransactionSync field
      queryClient.setQueryData(
        ["accounts"],
        (oldData: SerializedAccount[] | undefined) => {
          if (!oldData) return oldData;
          return oldData.map(account =>
            account.id === accountId
              ? { ...account, lastTransactionSync: new Date() }
              : account
          );
        }
      );
    },
    onError: (error: Error, accountId: string) => {
      console.error(
        `Error syncing current transactions for account ${accountId}:`,
        error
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
          lastSyncTime
        );
        if (secondsSinceLastSync < 30) {
          console.log(
            "Rate limit: Please wait before syncing account",
            account.id,
            "again"
          );
          return;
        }
      }

      const daysSinceLastUpdate = account.lastTransactionSync
        ? differenceInDays(new Date(), account.lastTransactionSync)
        : Infinity;

      // Update last sync time for this account
      setLastSyncTimes(prev => {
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
    ]
  );

  const sync1YearTransactions = useCallback(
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
          lastSyncTime
        );
        if (secondsSinceLastSync < 30) {
          console.log(
            "Rate limit: Please wait before syncing account",
            account.id,
            "again"
          );
          return;
        }
      }

      // Update last sync time for this account
      setLastSyncTimes(prev => {
        const newMap = new Map(prev);
        newMap.set(account.id, new Date());
        return newMap;
      });

      console.log("Syncing 1 year of transactions for account", account.id);
      return syncInitialTransactions1YearMutation.mutateAsync(account.id);
    },
    [syncInitialTransactions1YearMutation, syncingTransactions, lastSyncTimes]
  );

  return {
    syncTransactions,
    sync1YearTransactions,
    isSyncingTransactions: syncingTransactions.size > 0,
    syncingTransactions,
    completedTransactions,
    resetSyncingTransactions: () => {
      setSyncingTransactions(new Set());
      setCompletedTransactions(new Set());
    },
  };
}
