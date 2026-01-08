import { SerializedTransaction } from "../../serializers/transaction";
import { TransactionWithBalance } from "../types";

export function calculateGroupTotals(group: SerializedTransaction[]) {
  return group.reduce(
    (acc, transaction) => {
      const amount = transaction.amount ?? 0;
      if (transaction.creditDebitType === "CREDITO") {
        acc.credits += amount;
      } else {
        acc.debits += amount;
      }
      acc.total += amount;
      return acc;
    },
    { credits: 0, debits: 0, total: 0 }
  );
}

export function calculateAverageTransaction(
  transactions: SerializedTransaction[]
) {
  if (transactions.length === 0) return { average: 0, count: 0, total: 0 };

  const totals = calculateGroupTotals(transactions);
  return {
    average: totals.total / transactions.length,
    count: transactions.length,
    total: totals.total,
  };
}

export function calculateRunningBalance(transactions: SerializedTransaction[]) {
  return transactions
    .sort(
      (a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime()
    )
    .reduce(
      (acc, transaction) => {
        const amount =
          transaction.creditDebitType === "CREDITO"
            ? (transaction.amount ?? 0)
            : -(transaction.amount ?? 0);
        acc.balance += amount;
        acc.transactions.push({
          ...transaction,
          runningBalance: acc.balance,
        });
        return acc;
      },
      {
        balance: 0,
        transactions: [] as TransactionWithBalance[],
      }
    );
}

export function getLargestTransactions(
  transactions: SerializedTransaction[],
  limit: number
): SerializedTransaction[] {
  return [...transactions]
    .sort((a, b) => Math.abs(b.amount ?? 0) - Math.abs(a.amount ?? 0))
    .slice(0, limit);
}
