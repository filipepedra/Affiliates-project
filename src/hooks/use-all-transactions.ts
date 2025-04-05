import { useAccounts } from "./use-accounts";
import { getTransactions } from "@/lib/api";
import { useQueries } from "@tanstack/react-query";
import { compareDesc } from "date-fns";
import { useMemo } from "react";

export function useAllTransactions() {
  const { accounts } = useAccounts();

  // Create transaction queries for each account
  const accountQueries = useQueries({
    queries: accounts.map((account) => ({
      queryKey: ["transactions", account.id],
      // TODO: add pagination and filters (?)
      queryFn: () => getTransactions(account.id),
      enabled: !!account.id,
    })),
  });

  // Combine and process the results
  const result = useMemo(() => {
    const accountTransactionsData = accounts.map((account, index) => {
      const queryResult = accountQueries[index];
      return {
        accountId: account.id,
        brandName: account.brandName,
        transactions: queryResult.data ?? [],
        isLoading: queryResult.isLoading,
        error: queryResult.error as Error | null,
      };
    });

    return {
      // Combine all transactions into a single array
      transactions: accountTransactionsData
        .flatMap((data) => data.transactions)
        .sort((a, b) => compareDesc(b.dateTime, a.dateTime)),
      // Check if any query is loading
      isLoading: accountTransactionsData.some((data) => data.isLoading),
      // Get all errors
      errors: accountTransactionsData
        .filter((data) => data.error)
        .map((data) => ({
          accountId: data.accountId,
          brandName: data.brandName,
          error: data.error,
        })),
      // Return individual account data for filtering by bank
      accountTransactionsData,
    };
  }, [accounts, accountQueries]);

  return result;
}
