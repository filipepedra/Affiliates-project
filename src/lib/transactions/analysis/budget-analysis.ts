import { SerializedTransaction } from "../../serializers/transaction";
import { Budget, BudgetStatus } from "../types";
import { groupByType } from "../grouping/transaction-based";
import { calculateGroupTotals } from "./calculations";

export function compareExpensesAgainstBudget(
  transactions: SerializedTransaction[],
  budgets: Budget[],
) {
  const grouped = groupByType(transactions);
  return budgets.map((budget) => {
    const categoryTransactions = grouped[budget.category] || [];
    const { debits } = calculateGroupTotals(categoryTransactions);
    const percentageUsed = (debits / budget.amount) * 100;

    let status: BudgetStatus;
    if (percentageUsed >= 100) {
      status = "over";
    } else if (percentageUsed >= 80) {
      status = "warning";
    } else {
      status = "good";
    }

    return {
      category: budget.category,
      budget: budget.amount,
      spent: debits,
      remaining: budget.amount - debits,
      percentageUsed,
      status,
    };
  });
}

export function trackCategoryBudgetLimits(
  transactions: SerializedTransaction[],
  categoryLimits: { [key: string]: number },
) {
  const grouped = groupByType(transactions);
  return Object.entries(categoryLimits).map(([category, limit]) => {
    const categoryTransactions = grouped[category] || [];
    const { debits } = calculateGroupTotals(categoryTransactions);
    const percentageUsed = (debits / limit) * 100;

    let status: BudgetStatus;
    if (percentageUsed >= 100) {
      status = "over";
    } else if (percentageUsed >= 80) {
      status = "warning";
    } else {
      status = "good";
    }

    return {
      category,
      limit,
      spent: debits,
      remaining: limit - debits,
      percentageUsed,
      status,
    };
  });
}

export function getBudgetTrends(
  transactions: SerializedTransaction[],
  budgets: Budget[],
) {
  const grouped = groupByType(transactions);
  return budgets.map((budget) => {
    const categoryTransactions = grouped[budget.category] || [];
    const { debits } = calculateGroupTotals(categoryTransactions);
    const percentageUsed = (debits / budget.amount) * 100;

    return {
      category: budget.category,
      budget: budget.amount,
      spent: debits,
      remaining: budget.amount - debits,
      percentageUsed,
      trend:
        percentageUsed > 100
          ? "over"
          : percentageUsed > 80
            ? "warning"
            : "good",
    };
  });
}
