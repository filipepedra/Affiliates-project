import { SerializedTransaction } from "../../serializers/transaction";
import { Frequency } from "../types";
import { groupByCounterparty } from "../grouping/entity-based";
import { differenceInDays } from "date-fns";

export function findRecurringTransactions(
  transactions: SerializedTransaction[],
) {
  const grouped = groupByCounterparty(transactions);
  const recurring: {
    document: string;
    transactions: SerializedTransaction[];
    frequency: Frequency;
  }[] = [];

  Object.entries(grouped)
    .filter(([key]) => key !== "total")
    .forEach(([document, transactions]) => {
      if (transactions.length < 2) return;

      const sortedTransactions = [...transactions].sort(
        (a, b) =>
          new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime(),
      );

      const firstTransaction = sortedTransactions[0];
      const lastTransaction = sortedTransactions[sortedTransactions.length - 1];
      const daysBetween = differenceInDays(
        new Date(lastTransaction.dateTime),
        new Date(firstTransaction.dateTime),
      );

      let frequency: Frequency;
      if (daysBetween <= 7) {
        frequency = "daily";
      } else if (daysBetween <= 30) {
        frequency = "weekly";
      } else if (daysBetween <= 90) {
        frequency = "monthly";
      } else {
        frequency = "quarterly";
      }

      const isRecurring = sortedTransactions.every((transaction, index) => {
        if (index === 0) return true;
        const prevTransaction = sortedTransactions[index - 1];
        const daysDiff = differenceInDays(
          new Date(transaction.dateTime),
          new Date(prevTransaction.dateTime),
        );

        switch (frequency) {
          case "daily":
            return daysDiff <= 1;
          case "weekly":
            return daysDiff <= 7;
          case "monthly":
            return daysDiff <= 30;
          case "quarterly":
            return daysDiff <= 90;
        }
      });

      if (isRecurring) {
        recurring.push({
          document,
          transactions: sortedTransactions,
          frequency,
        });
      }
    });

  return recurring;
}

export function getTransactionFrequency(
  transactions: SerializedTransaction[],
): {
  document: string;
  frequency: {
    daily: number;
    weekly: number;
    monthly: number;
    quarterly: number;
  };
}[] {
  const grouped = groupByCounterparty(transactions);
  return Object.entries(grouped)
    .filter(([key]) => key !== "total")
    .map(([document, transactions]) => {
      const sortedTransactions = [...transactions].sort(
        (a, b) =>
          new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime(),
      );

      const frequency = {
        daily: 0,
        weekly: 0,
        monthly: 0,
        quarterly: 0,
      };

      sortedTransactions.forEach((transaction, index) => {
        if (index === 0) return;

        const prevTransaction = sortedTransactions[index - 1];
        const daysDiff = differenceInDays(
          new Date(transaction.dateTime),
          new Date(prevTransaction.dateTime),
        );

        if (daysDiff <= 1) frequency.daily++;
        if (daysDiff <= 7) frequency.weekly++;
        if (daysDiff <= 30) frequency.monthly++;
        if (daysDiff <= 90) frequency.quarterly++;
      });

      return { document, frequency };
    });
}
