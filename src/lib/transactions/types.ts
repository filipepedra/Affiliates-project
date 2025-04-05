import { SerializedTransaction } from "../serializers/transaction";

export type GroupedTransactions = {
  [key: string]: SerializedTransaction[];
  total: SerializedTransaction[];
};

export type Budget = {
  category: string;
  amount: number;
  period: "monthly" | "quarterly" | "yearly";
};

export type TransactionWithBalance = SerializedTransaction & {
  runningBalance: number;
};

export type Frequency = "daily" | "weekly" | "monthly" | "quarterly";

export type ChangeDirection = "increase" | "decrease" | "stable";

export type BudgetStatus = "over" | "warning" | "good";

export type TransactionSummary = {
  total: number;
  credits: number;
  debits: number;
  transactionCount: number;
};
