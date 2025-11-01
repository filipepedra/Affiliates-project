import { useAccounts } from "./use-accounts";
import { useCreditCards } from "./use-credit-cards";
import { getTransactions, getCreditCardTransactions } from "@/lib/api";
import { useQueries } from "@tanstack/react-query";
import { compareDesc } from "date-fns";
import { useMemo } from "react";
import { SerializedTransaction } from "@/lib/serializers/transaction";
import { SerializedCreditCardTransaction } from "@/lib/serializers/credit-card-transaction";

export function useAllTransactions() {
  const { accounts } = useAccounts();
  const { creditCards } = useCreditCards();

  // Create transaction queries for each account
  const accountQueries = useQueries({
    queries: accounts.map(account => ({
      queryKey: ["transactions", account.id],
      // TODO: add pagination and filters (?)
      queryFn: () => getTransactions(account.id),
      enabled: !!account.id,
    })),
  });

  // Create credit card transaction queries for each credit card
  const creditCardQueries = useQueries({
    queries: creditCards.map(creditCard => ({
      queryKey: ["credit-card-transactions", creditCard.id],
      queryFn: () => getCreditCardTransactions(creditCard.id),
      enabled: !!creditCard.id,
    })),
  });

  // Helper function to normalize credit card transaction to bank transaction structure
  const normalizeCreditCardTransaction = (
    transaction: SerializedCreditCardTransaction
  ): SerializedTransaction => ({
    id: transaction.id,
    // Credit cards use creditCardId as accountId
    accountId: transaction.creditCardAccountId,
    name: transaction.transactionName,
    type: transaction.transactionType,
    paymentType: transaction.paymentType || "CREDIT_CARD",
    amount: transaction.amount.amount,
    currency: transaction.amount.currency,
    creditDebitType: transaction.creditDebitType,
    dateTime: transaction.transactionDateTime,
    counterparty: undefined, // Credit cards don't have counterparty info
  });

  // Helper function to ensure amount is always a number
  const normalizeAmount = (
    amount: number | { amount: number } | undefined
  ): number => {
    if (typeof amount === "number") {
      return amount;
    }
    if (amount && typeof amount === "object" && "amount" in amount) {
      return amount.amount;
    }
    return 0;
  };

  // Helper function to normalize transaction amount
  const normalizeTransaction = (
    transaction: SerializedTransaction
  ): SerializedTransaction => ({
    ...transaction,
    amount: normalizeAmount(transaction.amount),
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

    const creditCardTransactionsData = creditCards.map((creditCard, index) => {
      const queryResult = creditCardQueries[index];
      return {
        creditCardId: creditCard.id,
        brandName: creditCard.brandName,
        transactions: queryResult.data ?? [],
        isLoading: queryResult.isLoading,
        error: queryResult.error as Error | null,
      };
    });

    const transactions = accountTransactionsData
      .flatMap(data => data.transactions)
      .map(normalizeTransaction)
      .sort((a, b) => compareDesc(a.dateTime, b.dateTime));

    const creditCardTransactions = creditCardTransactionsData
      .flatMap(data => data.transactions)
      .sort((a, b) =>
        compareDesc(a.transactionDateTime, b.transactionDateTime)
      );

    // Merge all transactions and sort by date, normalizing credit card transactions
    const allTransactions: (SerializedTransaction & {
      type: "bank" | "credit-card";
    })[] = [
      ...transactions.map(t => ({ ...t, type: "bank" as const })),
      ...creditCardTransactions.map(t => ({
        ...normalizeTransaction(normalizeCreditCardTransaction(t)),
        type: "credit-card" as const,
      })),
    ].sort((a, b) => compareDesc(a.dateTime, b.dateTime));

    return {
      // Regular bank account transactions (already normalized)
      transactions,
      // Credit card transactions (raw, not normalized)
      creditCardTransactions,
      // All transactions merged and sorted (all normalized with amount as number)
      allTransactions,
      // Check if any query is loading
      isLoading:
        accountTransactionsData.some(data => data.isLoading) ||
        creditCardTransactionsData.some(data => data.isLoading),
      // Get all errors
      errors: [
        ...accountTransactionsData
          .filter(data => data.error)
          .map(data => ({
            accountId: data.accountId,
            brandName: data.brandName,
            error: data.error,
            type: "bank" as const,
          })),
        ...creditCardTransactionsData
          .filter(data => data.error)
          .map(data => ({
            creditCardId: data.creditCardId,
            brandName: data.brandName,
            error: data.error,
            type: "credit-card" as const,
          })),
      ],
      // Return individual account data for filtering by bank
      accountTransactionsData,
      // Return individual credit card data for filtering by credit card
      creditCardTransactionsData,
    };
  }, [accounts, accountQueries, creditCards, creditCardQueries]);

  return result;
}
