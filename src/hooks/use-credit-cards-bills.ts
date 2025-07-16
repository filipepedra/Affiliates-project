import { syncCreditCardBills, syncCreditCardBillTransactions } from "@/lib/api";
import { SerializedCreditCardBill } from "@/lib/serializers/credit-card-bill";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { differenceInSeconds } from "date-fns";
import { useState } from "react";

export function useSyncCreditCardsBills() {
  const queryClient = useQueryClient();
  const [syncingBills, setSyncingBills] = useState<Set<string>>(new Set());
  const [completedBills, setCompletedBills] = useState<Set<string>>(new Set());
  const [lastSyncTimes, setLastSyncTimes] = useState<Map<string, Date>>(
    new Map(),
  );

  const [syncingBillTransactions, setSyncingBillTransactions] = useState<
    Set<string>
  >(new Set());
  const [completedBillTransactions, setCompletedBillTransactions] = useState<
    Set<string>
  >(new Set());

  const syncCreditCardBillTransactionsMutation = useMutation({
    mutationFn: async ({
      billId,
      creditCardAccountId,
    }: {
      billId: string;
      creditCardAccountId: string;
    }) => {
      return syncCreditCardBillTransactions(creditCardAccountId, billId);
    },
    onMutate: ({ creditCardAccountId, billId }) => {
      setSyncingBillTransactions((prev) =>
        new Set(prev).add(`${creditCardAccountId}-${billId}`),
      );
      setCompletedBillTransactions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(`${creditCardAccountId}-${billId}`);
        return newSet;
      });
    },
    onSettled: (_, __, { creditCardAccountId, billId }) => {
      setSyncingBillTransactions((prev) => {
        const newSet = new Set(prev);
        newSet.delete(`${creditCardAccountId}-${billId}`);
        return newSet;
      });
      setCompletedBillTransactions((prev) =>
        new Set(prev).add(`${creditCardAccountId}-${billId}`),
      );
    },
    onSuccess: ({ transactions }, { billId, creditCardAccountId }) => {
      queryClient.setQueryData(
        ["credit-card-bills", creditCardAccountId],
        (oldData: SerializedCreditCardBill[] | undefined) => {
          if (!oldData) return oldData;

          return oldData.map((bill) =>
            bill.id === billId
              ? { ...bill, transactions: transactions ?? [] }
              : bill,
          );
        },
      );
    },
    onError: (error: Error) => {
      console.error("Erro ao sincronizar transações da fatura", error);
    },
  });

  const syncCreditCardBillsMutation = useMutation({
    mutationFn: async (creditCardAccountId: string) => {
      // Check rate limiting for this account
      const lastSyncTime = lastSyncTimes.get(creditCardAccountId);
      if (lastSyncTime) {
        const secondsSinceLastSync = differenceInSeconds(
          new Date(),
          lastSyncTime,
        );
        if (secondsSinceLastSync < 20) {
          console.log(
            "Rate limit: Skipping bills sync for account",
            creditCardAccountId,
          );

          return {
            bills: [],
            message: "Rate limit: Using cached bills data",
          };
        }
      }

      // Update last sync time for this account
      setLastSyncTimes((prev) => {
        const newMap = new Map(prev);
        newMap.set(creditCardAccountId, new Date());
        return newMap;
      });

      return syncCreditCardBills(creditCardAccountId);
    },
    onMutate: (creditCardAccountId) => {
      setSyncingBills((prev) => new Set(prev).add(creditCardAccountId));
      setCompletedBills((prev) => {
        const newSet = new Set(prev);
        newSet.delete(creditCardAccountId);
        return newSet;
      });
    },
    onSettled: (_, __, creditCardAccountId) => {
      setSyncingBills((prev) => {
        const newSet = new Set(prev);
        newSet.delete(creditCardAccountId);
        return newSet;
      });
      setCompletedBills((prev) => new Set(prev).add(creditCardAccountId));
    },
    onSuccess: ({ bills: newBills }) => {
      newBills.forEach((bill) => {
        // Only sync if no transactions or bill is from current/last month
        const billDate = new Date(bill.dueDate);
        const currentDate = new Date();
        const lastMonth = new Date();
        lastMonth.setMonth(currentDate.getMonth() - 1);

        const isBillFromCurrentOrLastMonth =
          (billDate.getMonth() === lastMonth.getMonth() ||
            billDate.getMonth() === currentDate.getMonth()) &&
          billDate.getFullYear() === lastMonth.getFullYear();

        if (!bill.transactions?.length || isBillFromCurrentOrLastMonth) {
          //  TODO: skipping for now, because it's not working as expected
          // syncCreditCardBillTransactionsMutation.mutate({
          //   creditCardAccountId: creditCardAccountId ?? accountId ?? "",
          //   billId: bill.id,
          // });
        }
      });
    },
    onError: (error: Error) => {
      console.error("Erro ao sincronizar faturas", error);
    },
  });

  return {
    syncBills: (creditCardAccountId: string) =>
      syncCreditCardBillsMutation.mutate(creditCardAccountId),
    isSyncingBills: syncingBills.size > 0,
    syncingBills,
    completedBills,
    syncBillsError: syncCreditCardBillsMutation.error,
    isSyncingBillTransactions: syncingBillTransactions.size > 0,
    syncingBillTransactions,
    completedBillTransactions,
    syncBillTransactions: (billId: string, creditCardAccountId: string) =>
      syncCreditCardBillTransactionsMutation.mutate({
        billId,
        creditCardAccountId,
      }),
  };
}
