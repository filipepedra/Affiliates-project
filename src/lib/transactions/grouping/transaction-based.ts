import { SerializedTransaction } from "../../serializers/transaction";
import { GroupedTransactions } from "../types";

export function groupByType(
  transactions: SerializedTransaction[],
): GroupedTransactions {
  return transactions.reduce((acc, transaction) => {
    const key = transaction?.creditDebitType;

    if (!acc[key]) {
      acc[key] = [];
    }
    acc[key].push(transaction);
    acc.total = transactions;

    return acc;
  }, {} as GroupedTransactions);
}

export function groupByPaymentType(
  transactions: SerializedTransaction[],
): GroupedTransactions {
  return transactions.reduce((acc, transaction) => {
    const key = transaction?.paymentType;

    if (!acc[key]) {
      acc[key] = [];
    }
    acc[key].push(transaction);
    acc.total = transactions;

    return acc;
  }, {} as GroupedTransactions);
}

export function groupByTransactionType(
  transactions: SerializedTransaction[],
): GroupedTransactions {
  return transactions.reduce((acc, transaction) => {
    const key = transaction?.type;

    if (!acc[key]) {
      acc[key] = [];
    }
    acc[key].push(transaction);
    acc.total = transactions;

    return acc;
  }, {} as GroupedTransactions);
}

export function groupByCurrency(
  transactions: SerializedTransaction[],
): GroupedTransactions {
  return transactions.reduce((acc, transaction) => {
    const key = transaction?.currency;

    if (!acc[key]) {
      acc[key] = [];
    }
    acc[key].push(transaction);
    acc.total = transactions;

    return acc;
  }, {} as GroupedTransactions);
}
