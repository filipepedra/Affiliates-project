import { useMemo } from "react";
import {
  type FinancesViewHooks,
} from "@/components/finances/FinancesView";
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
      useAccounts: () => useAdminAccounts(selectedUserId),
      useCreditCards: () => useAdminCreditCards(selectedUserId),
      useAllTransactions: () => useAdminAllTransactions(selectedUserId),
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
