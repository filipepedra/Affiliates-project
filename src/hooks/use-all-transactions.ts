import { useAccounts } from "./use-accounts";
import { useCreditCards } from "./use-credit-cards";
import { getTransactions, getCreditCardTransactions } from "@/lib/api";
import { useQueries } from "@tanstack/react-query";
import { compareDesc } from "date-fns";
import { useMemo } from "react";
import { SerializedTransaction } from "@/lib/serializers/transaction";
import { SerializedCreditCardTransaction } from "@/lib/serializers/credit-card-transaction";
import { DEFAULT_CURRENCY } from "@/lib/constants/currency";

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
  ): SerializedTransaction => {
    const converted = (() => {
      try {
        return typeof transaction.brazilianAmount?.amount === "number"
          ? transaction.brazilianAmount.amount
          : transaction.amount.amount;
      } catch (error) {
        console.error("Failed to normalize credit card transaction", {
          transactionId: transaction.id,
          error,
        });
        return 0;
      }
    })();
    return {
      id: transaction.id,
      // Credit cards use creditCardId as accountId
      accountId: transaction.creditCardAccountId,
      name: transaction.transactionName,
      type: transaction.transactionType,
      paymentType: transaction.paymentType || "CREDIT_CARD",
      amount: converted,
      currency: DEFAULT_CURRENCY,
      brazilianAmount: converted,
      originalAmount: transaction.amount.amount,
      originalCurrency: transaction.amount.currency,
      sourceType: undefined,
      isManual: undefined,
      manualTransactionId: undefined,
      creditDebitType: transaction.creditDebitType,
      dateTime: transaction.billPostDate ?? transaction.transactionDateTime,
      counterparty: undefined, // Credit cards don't have counterparty info
    };
  };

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
      .sort((a, b) => compareDesc(a.dateTime, b.dateTime));

    const creditCardTransactions = creditCardTransactionsData
      .flatMap(data => data.transactions)
      .sort((a, b) =>
        compareDesc(
          a.billPostDate ?? a.transactionDateTime,
          b.billPostDate ?? b.transactionDateTime
        )
      );

    // Merge all transactions and sort by date, normalizing credit card transactions
    const allTransactions: (SerializedTransaction & {
      type: "bank" | "credit-card";
    })[] = [
      ...transactions.map(t => ({ ...t, type: "bank" as const })),
      ...creditCardTransactions.map(t => ({
        ...normalizeCreditCardTransaction(t),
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
