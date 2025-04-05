import { SerializedTransaction } from "../../serializers/transaction";
import { isWithinInterval, subDays } from "date-fns";

export function getTransactionsInRange(
  transactions: SerializedTransaction[],
  start: Date,
  end: Date,
): SerializedTransaction[] {
  return transactions.filter((transaction) => {
    const date = new Date(transaction.dateTime);
    return isWithinInterval(date, { start, end });
  });
}

export function getRecentTransactions(
  transactions: SerializedTransaction[],
  days: number,
): SerializedTransaction[] {
  const end = new Date();
  const start = subDays(end, days);
  return getTransactionsInRange(transactions, start, end);
}

export function getDateRange(transactions: SerializedTransaction[]) {
  if (transactions.length === 0) return null;

  const dates = transactions.map((t) => new Date(t.dateTime));
  return {
    start: new Date(Math.min(...dates.map((d) => d.getTime()))),
    end: new Date(Math.max(...dates.map((d) => d.getTime()))),
  };
}
