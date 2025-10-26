import { useMemo } from "react";

export function useAdminSyncTransactions() {
  const completedTransactions = useMemo(() => new Set<string>(), []);

  return {
    isSyncingTransactions: false,
    completedTransactions,
  };
}

export function useAdminSyncCreditCardTransactions() {
  const completedCreditCardTransactions = useMemo(() => new Set<string>(), []);

  return {
    isSyncingCreditCardTransactions: false,
    completedCreditCardTransactions,
  };
}
