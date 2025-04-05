import { SerializedTransaction } from "../../serializers/transaction";
import { GroupedTransactions } from "../types";
import {
  formatDate,
  getWeekNumber,
  getMonthKey,
  getQuarterKey,
} from "../date-utils";

export function groupByDay(
  transactions: SerializedTransaction[],
): GroupedTransactions {
  return transactions.reduce((acc, transaction) => {
    const date = new Date(transaction.dateTime);
    const key = formatDate(date);

    if (!acc[key]) {
      acc[key] = [];
    }
    acc[key].push(transaction);
    acc.total = transactions;

    return acc;
  }, {} as GroupedTransactions);
}

export function groupByWeek(
  transactions: SerializedTransaction[],
): GroupedTransactions {
  return transactions.reduce((acc, transaction) => {
    const date = new Date(transaction.dateTime);
    const key = getWeekNumber(date);

    if (!acc[key]) {
      acc[key] = [];
    }
    acc[key].push(transaction);
    acc.total = transactions;

    return acc;
  }, {} as GroupedTransactions);
}

export function groupByMonth(
  transactions: SerializedTransaction[],
): GroupedTransactions {
  return transactions.reduce((acc, transaction) => {
    const date = new Date(transaction.dateTime);
    const key = getMonthKey(date);

    if (!acc[key]) {
      acc[key] = [];
    }
    acc[key].push(transaction);
    acc.total = transactions;

    return acc;
  }, {} as GroupedTransactions);
}

export function groupByQuarter(
  transactions: SerializedTransaction[],
): GroupedTransactions {
  return transactions.reduce((acc, transaction) => {
    const date = new Date(transaction.dateTime);
    const key = getQuarterKey(date);

    if (!acc[key]) {
      acc[key] = [];
    }
    acc[key].push(transaction);
    acc.total = transactions;

    return acc;
  }, {} as GroupedTransactions);
}
