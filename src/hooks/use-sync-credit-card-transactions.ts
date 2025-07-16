import {
  syncCreditCardTransactions as syncCreditCardTransactionsApi,
  syncCreditCardCurrentTransactions,
} from "@/lib/api";
import { SerializedCreditCard } from "@/lib/serializers";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  differenceInDays,
  differenceInSeconds,
  subMonths,
  format,
  addMonths,
} from "date-fns";
import { useCallback, useState } from "react";

export function useSyncCreditCardTransactions() {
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
  const [syncLocks, setSyncLocks] = useState<Map<string, boolean>>(new Map());

  const acquireLock = useCallback(
    (accountId: string) => {
      setSyncLocks((prev) => {
        if (prev.get(accountId)) {
          return prev; // Lock already acquired
        }
        const newMap = new Map(prev);
        newMap.set(accountId, true);
        return newMap;
      });
      return !syncLocks.get(accountId); // Return true if we acquired the lock
    },
    [syncLocks],
  );

  const releaseLock = useCallback((accountId: string) => {
    setSyncLocks((prev) => {
      const newMap = new Map(prev);
      newMap.delete(accountId);
      return newMap;
    });
  }, []);

  const syncInitialTransactions1YearMutation = useMutation({
    mutationFn: async ({ accountId }: { accountId: string }) => {
      if (!acquireLock(accountId)) {
        console.error(
          `Another sync is already in progress for credit card ${accountId}. Skipping...`,
        );
        return;
      }

      try {
        console.log(`🔄 Starting 1-year sync for credit card ${accountId}`);
        const now = new Date();
        const oneYearAgo = subMonths(now, 12);

        // Create an array of 3-month chunks
        const chunks = [];
        for (
          let startDate = oneYearAgo;
          startDate < now;
          startDate = addMonths(startDate, 3)
        ) {
          const endDate = addMonths(startDate, 3);
          const fromBookingDate = format(startDate, "yyyy-MM-dd");
          const toBookingDate = format(endDate, "yyyy-MM-dd");
          chunks.push({ fromBookingDate, toBookingDate });
          console.log(
            `📅 Created chunk for credit card ${accountId}: ${fromBookingDate} to ${toBookingDate}`,
          );
        }

        console.log(
          `🔄 Processing ${chunks.length} chunks in parallel for credit card ${accountId}`,
        );

        // Process all chunks in parallel
        await Promise.all(
          chunks.map(async ({ fromBookingDate, toBookingDate }) => {
            console.log(
              `🔄 Starting chunk ${fromBookingDate} to ${toBookingDate} for credit card ${accountId}`,
            );
            let page = 1;
            let paginationKey: string | undefined = undefined;
            const pageSize = 100;
            let totalTransactions = 0;

            do {
              console.log(
                `📄 Processing page ${page} for chunk ${fromBookingDate} to ${toBookingDate} (credit card ${accountId}) - paginationKey: ${paginationKey}`,
              );
              const response = await syncCreditCardTransactionsApi(
                accountId,
                fromBookingDate,
                toBookingDate,
                page,
                pageSize,
                paginationKey,
              );

              totalTransactions += response.transactions.length;

              console.log(
                `✅ Processed ${response.transactions.length} transactions on page ${page} for chunk ${fromBookingDate} to ${toBookingDate} (credit card ${accountId})`,
              );

              // Update pagination key for next iteration
              // TODO: Figure out how to retrieve the pagination key from the API
              paginationKey = undefined; // response.paginationKey;
              page++;

              // If we got less than pageSize items, we've reached the end
              if (response.transactions.length < pageSize) {
                break;
              }
            } while (paginationKey);

            console.log(
              `✅ Completed chunk ${fromBookingDate} to ${toBookingDate} for credit card ${accountId}. Total transactions: ${totalTransactions}`,
            );
          }),
        );

        console.log(`✅ Completed 1-year sync for credit card ${accountId}`);
      } catch (error) {
        console.error(
          `❌ Error during 1-year sync for credit card ${accountId}:`,
          error,
        );
        throw error;
      } finally {
        releaseLock(accountId);
        console.log(`🔓 Released lock for credit card ${accountId}`);
      }
    },
    onMutate: ({ accountId }: { accountId: string }) => {
      setSyncingTransactions((prev) => new Set(prev).add(accountId));
      setCompletedTransactions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
    },
    onSettled: (_data, _error, { accountId }: { accountId: string }) => {
      setSyncingTransactions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
      setCompletedTransactions((prev) => new Set(prev).add(accountId));
    },
    onSuccess: (_data, { accountId }: { accountId: string }) => {
      queryClient.invalidateQueries({
        queryKey: ["credit-card-transactions", accountId],
      });

      // Update the credit card's lastTransactionUpdate field
      queryClient.setQueryData(
        ["credit-cards"],
        (oldData: SerializedCreditCard[] | undefined) => {
          if (!oldData) return oldData;
          return oldData.map((creditCard) =>
            creditCard.id === accountId
              ? { ...creditCard, lastTransactionUpdate: new Date() }
              : creditCard,
          );
        },
      );
    },
    onError: (error: Error, { accountId }: { accountId: string }) => {
      console.error(
        `Error syncing transactions for credit card ${accountId}:`,
        error,
      );
    },
  });

  const syncTransactionsMutation = useMutation({
    mutationFn: ({ accountId }: { accountId: string }) =>
      syncCreditCardTransactionsApi(accountId),
    onMutate: ({ accountId }: { accountId: string }) => {
      setSyncingTransactions((prev) => new Set(prev).add(accountId));
      setCompletedTransactions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
    },
    onSettled: (_data, _error, { accountId }: { accountId: string }) => {
      setSyncingTransactions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
      setCompletedTransactions((prev) => new Set(prev).add(accountId));
    },
    onSuccess: (_data, { accountId }: { accountId: string }) => {
      queryClient.invalidateQueries({
        queryKey: ["credit-card-transactions", accountId],
      });

      // Update the credit card's lastTransactionUpdate field
      queryClient.setQueryData(
        ["credit-cards"],
        (oldData: SerializedCreditCard[] | undefined) => {
          if (!oldData) return oldData;
          return oldData.map((creditCard) =>
            creditCard.id === accountId
              ? { ...creditCard, lastTransactionUpdate: new Date() }
              : creditCard,
          );
        },
      );
    },
    onError: (error: Error, { accountId }: { accountId: string }) => {
      console.error(
        `Error syncing transactions for credit card ${accountId}:`,
        error,
      );
    },
  });

  const syncCurrentTransactionsMutation = useMutation({
    mutationFn: ({ accountId }: { accountId: string }) =>
      syncCreditCardCurrentTransactions(accountId),
    onMutate: ({ accountId }: { accountId: string }) => {
      setSyncingTransactions((prev) => new Set(prev).add(accountId));
      setCompletedTransactions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
    },
    onSettled: (_data, _error, { accountId }: { accountId: string }) => {
      setSyncingTransactions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(accountId);
        return newSet;
      });
      setCompletedTransactions((prev) => new Set(prev).add(accountId));
    },
    onSuccess: (_data, { accountId }: { accountId: string }) => {
      queryClient.invalidateQueries({
        queryKey: ["credit-card-transactions", accountId],
      });

      // Update the credit card's lastTransactionUpdate field
      queryClient.setQueryData(
        ["credit-cards"],
        (oldData: SerializedCreditCard[] | undefined) => {
          if (!oldData) return oldData;
          return oldData.map((creditCard) =>
            creditCard.id === accountId
              ? { ...creditCard, lastTransactionUpdate: new Date() }
              : creditCard,
          );
        },
      );
    },
    onError: (error: Error, { accountId }: { accountId: string }) => {
      console.error(
        `Error syncing current transactions for credit card ${accountId}:`,
        error,
      );
    },
  });

  const syncCreditCardTransactions = useCallback(
    async (creditCard: SerializedCreditCard) => {
      // Check if we're already syncing this credit card
      if (syncingTransactions.has(creditCard.id)) {
        console.log(
          "Already syncing transactions for credit card",
          creditCard.id,
        );
        return;
      }

      // Check rate limiting for this specific credit card
      const lastSyncTime = lastSyncTimes.get(creditCard.id);
      if (lastSyncTime) {
        const secondsSinceLastSync = differenceInSeconds(
          new Date(),
          lastSyncTime,
        );
        if (secondsSinceLastSync < 30) {
          console.log(
            "Rate limit: Please wait before syncing credit card",
            creditCard.id,
            "again",
          );
          return;
        }
      }

      const daysSinceLastUpdate = creditCard.lastTransactionUpdate
        ? differenceInDays(new Date(), creditCard.lastTransactionUpdate)
        : Infinity;

      // Update last sync time for this credit card
      setLastSyncTimes((prev) => {
        const newMap = new Map(prev);
        newMap.set(creditCard.id, new Date());
        return newMap;
      });

      if (daysSinceLastUpdate > 7) {
        console.log("Syncing transactions for credit card", creditCard.id);
        return syncTransactionsMutation.mutateAsync({
          accountId: creditCard.id,
        });
      } else {
        console.log(
          "Syncing current transactions for credit card",
          creditCard.id,
        );
        return syncCurrentTransactionsMutation.mutateAsync({
          accountId: creditCard.id,
        });
      }
    },
    [
      syncCurrentTransactionsMutation,
      syncTransactionsMutation,
      syncingTransactions,
      lastSyncTimes,
    ],
  );

  const sync1YearCreditCardTransactions = useCallback(
    async (creditCard: SerializedCreditCard) => {
      // Check if we're already syncing this credit card
      if (syncingTransactions.has(creditCard.id)) {
        console.log(
          "Already syncing transactions for credit card",
          creditCard.id,
        );
        return;
      }

      // Check rate limiting for this specific credit card
      const lastSyncTime = lastSyncTimes.get(creditCard.id);
      if (lastSyncTime) {
        const secondsSinceLastSync = differenceInSeconds(
          new Date(),
          lastSyncTime,
        );
        if (secondsSinceLastSync < 30) {
          console.log(
            "Rate limit: Please wait before syncing credit card",
            creditCard.id,
            "again",
          );
          return;
        }
      }

      // Update last sync time for this credit card
      setLastSyncTimes((prev) => {
        const newMap = new Map(prev);
        newMap.set(creditCard.id, new Date());
        return newMap;
      });

      console.log(
        "Syncing 1 year of transactions for credit card",
        creditCard.id,
      );
      return syncInitialTransactions1YearMutation.mutateAsync({
        accountId: creditCard.id,
      });
    },
    [syncInitialTransactions1YearMutation, syncingTransactions, lastSyncTimes],
  );

  return {
    syncCreditCardTransactions,
    sync1YearCreditCardTransactions,
    isSyncingCreditCardTransactions: syncingTransactions.size > 0,
    syncingCreditCardTransactions: syncingTransactions,
    completedCreditCardTransactions: completedTransactions,
    resetSyncingCreditCardTransactions: () => {
      setSyncingTransactions(new Set());
      setCompletedTransactions(new Set());
    },
  };
}
