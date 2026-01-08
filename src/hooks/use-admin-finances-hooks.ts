import { useMemo } from "react";
import { type FinancesViewHooks } from "@/components/finances/FinancesView";
import { useAdminAccounts } from "@/hooks/use-admin-accounts";
import { useAdminAllTransactions } from "@/hooks/use-admin-all-transactions";
import { useAdminCategoryTransactions } from "@/hooks/use-admin-category-transactions";
import { useAdminCreditCards } from "@/hooks/use-admin-credit-cards";
import {
  useAdminUnifiedTransactions,
  useAdminUnifiedTransactionsForMonth,
} from "@/hooks/use-admin-unified-transactions";

export function useAdminFinancesHooks(
  selectedUserId?: string,
  selectedUserMonthStartDay?: number
): Partial<FinancesViewHooks> {
  return useMemo<Partial<FinancesViewHooks>>(
    () => ({
      useAccounts: () => {
        const data = useAdminAccounts(selectedUserId);
        return {
          accounts: data.accounts,
          isLoadingAccounts: data.isLoading,
          isFetchedAccounts: true,
          errorAccounts: data.error ?? null,
          syncAccounts: () => undefined,
          syncAccountsAsync: async () => ({
            message: "",
            updatedCount: 0,
            failedToUpdateCount: 0,
            accounts: [],
          }),
          isSyncingAccounts: false,
          syncingAccounts: new Set<string>(),
          completedAccounts: new Set<string>(),
          syncAccountsError: null,
          syncAccountBalance: () => undefined,
          isSyncingBalance: false,
          syncBalanceError: null,
        };
      },
      useCreditCards: () => {
        const data = useAdminCreditCards(selectedUserId);
        return {
          creditCards: data.creditCards,
          isLoadingCreditCards: data.isLoadingCreditCards,
          isFetchedCreditCards: data.isFetchedCreditCards,
          errorCreditCards: data.errorCreditCards ?? null,
          syncCreditCards: () => undefined,
          syncCreditCardsAsync: async () => ({
            message: "",
            updatedCount: 0,
            failedToUpdateCount: 0,
            creditCards: [],
          }),
          isSyncingCreditCards: false,
          syncingCreditCards: new Set<string>(),
          completedCreditCards: new Set<string>(),
          syncCreditCardsError: null,
        };
      },
      useAllTransactions: () => {
        const data = useAdminAllTransactions(selectedUserId);
        const allTransactions = data.allTransactions.map(transaction => ({
          ...transaction,
          type: "bank" as const,
        }));
        return {
          transactions: data.allTransactions,
          allTransactions,
          isLoading: data.isLoading,
          error: data.error ?? null,
          refetch: data.refetch,
          creditCardTransactions: [],
          errors: [],
          accountTransactionsData: [],
          creditCardTransactionsData: [],
        };
      },
      useUnifiedTransactions: type =>
        useAdminUnifiedTransactions(type, selectedUserId),
      useUnifiedTransactionsForMonth: (type, monthIndex) =>
        useAdminUnifiedTransactionsForMonth(type, monthIndex, selectedUserId),
      useCategoryTransactions: (type, monthIndex, categoryName) =>
        useAdminCategoryTransactions(
          type,
          monthIndex,
          categoryName,
          selectedUserId,
          selectedUserMonthStartDay
        ),
      useSyncTransactions: () => ({
        syncTransactions: async () => undefined,
        sync1YearTransactions: async () => undefined,
        isSyncingTransactions: false,
        syncingTransactions: new Set<string>(),
        completedTransactions: new Set<string>(),
        resetSyncingTransactions: () => {},
      }),
      useSyncCreditCardTransactions: () => ({
        syncCreditCardTransactions: async () => undefined,
        sync1YearCreditCardTransactions: async () => undefined,
        isSyncingCreditCardTransactions: false,
        syncingCreditCardTransactions: new Set<string>(),
        completedCreditCardTransactions: new Set<string>(),
        resetSyncingCreditCardTransactions: () => {},
      }),
    }),
    [selectedUserId, selectedUserMonthStartDay]
  );
}
