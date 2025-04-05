import { SerializedTransaction } from "../../serializers/transaction";
import { GroupedTransactions } from "../types";

export function groupByAccount(
  transactions: SerializedTransaction[],
): GroupedTransactions {
  return transactions.reduce((acc, transaction) => {
    const key = transaction?.counterparty?.account?.bankCode;

    if (!key) {
      return acc;
    }

    if (!acc[key]) {
      acc[key] = [];
    }
    acc[key].push(transaction);
    acc.total = transactions;

    return acc;
  }, {} as GroupedTransactions);
}

export function groupByCounterparty(
  transactions: SerializedTransaction[],
): GroupedTransactions {
  return transactions.reduce((acc, transaction) => {
    const key = transaction?.counterparty?.document?.number;

    if (!key) {
      return acc;
    }

    if (!acc[key]) {
      acc[key] = [];
    }
    acc[key].push(transaction);
    acc.total = transactions;

    return acc;
  }, {} as GroupedTransactions);
}

export function groupByCounterpartyBank(
  transactions: SerializedTransaction[],
): GroupedTransactions {
  return transactions.reduce((acc, transaction) => {
    const key = transaction?.counterparty?.account?.bankCode;

    if (!key) {
      return acc;
    }

    if (!acc[key]) {
      acc[key] = [];
    }
    acc[key].push(transaction);
    acc.total = transactions;

    return acc;
  }, {} as GroupedTransactions);
}
