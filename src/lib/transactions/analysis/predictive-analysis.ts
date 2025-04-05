import { SerializedTransaction } from "../../serializers/transaction";
import { groupByMonth } from "../grouping/time-based";
import { calculateGroupTotals } from "./calculations";
import { findRecurringTransactions } from "./pattern-analysis";

export function forecastFutureExpenses(
  transactions: SerializedTransaction[],
  monthsAhead: number = 3,
) {
  const grouped = groupByMonth(transactions);
  const months = Object.entries(grouped)
    .filter(([key]) => key !== "total")
    .sort(([a], [b]) => a.localeCompare(b));

  if (months.length < 3) {
    return null; // Need at least 3 months of data for meaningful prediction
  }

  const monthlyTotals = months.map(([, transactions]) => {
    const { debits } = calculateGroupTotals(transactions);
    return debits;
  });

  // Calculate average monthly growth rate
  const growthRates = monthlyTotals.slice(1).map((total, index) => {
    const previousTotal = monthlyTotals[index];
    return ((total - previousTotal) / previousTotal) * 100;
  });

  const averageGrowthRate =
    growthRates.reduce((sum, rate) => sum + rate, 0) / growthRates.length;

  // Forecast future months
  const lastMonthTotal = monthlyTotals[monthlyTotals.length - 1];
  const forecasts = Array.from({ length: monthsAhead }, (_, index) => {
    const monthNumber = index + 1;
    const forecastedAmount =
      lastMonthTotal * Math.pow(1 + averageGrowthRate / 100, monthNumber);
    return {
      monthNumber,
      forecastedAmount,
      growthRate: averageGrowthRate,
    };
  });

  return {
    currentAverage:
      monthlyTotals.reduce((sum, total) => sum + total, 0) /
      monthlyTotals.length,
    averageGrowthRate,
    forecasts,
  };
}

export function identifyUpcomingLargeExpenses(
  transactions: SerializedTransaction[],
) {
  const recurring = findRecurringTransactions(transactions);
  const { debits } = calculateGroupTotals(transactions);
  const averageTransaction = debits / transactions.length;

  // Find large recurring transactions
  const largeRecurring = recurring.filter(({ transactions }) => {
    const { debits } = calculateGroupTotals(transactions);
    return debits / transactions.length > averageTransaction * 2;
  });

  // Predict next occurrence based on frequency
  const now = new Date();
  const upcoming = largeRecurring.map(
    ({ document, transactions, frequency }) => {
      const lastTransaction = transactions[transactions.length - 1];
      const lastDate = new Date(lastTransaction.dateTime);
      const { debits } = calculateGroupTotals(transactions);
      const averageAmount = debits / transactions.length;

      let nextDate: Date;
      switch (frequency) {
        case "daily":
          nextDate = new Date(lastDate.setDate(lastDate.getDate() + 1));
          break;
        case "weekly":
          nextDate = new Date(lastDate.setDate(lastDate.getDate() + 7));
          break;
        case "monthly":
          nextDate = new Date(lastDate.setMonth(lastDate.getMonth() + 1));
          break;
        case "quarterly":
          nextDate = new Date(lastDate.setMonth(lastDate.getMonth() + 3));
          break;
      }

      return {
        document,
        frequency,
        averageAmount,
        lastDate,
        nextDate,
        daysUntil: Math.ceil(
          (nextDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24),
        ),
      };
    },
  );

  return upcoming.sort((a, b) => a.daysUntil - b.daysUntil);
}

export function predictCategorySpending(transactions: SerializedTransaction[]) {
  const grouped = groupByMonth(transactions);
  const months = Object.entries(grouped)
    .filter(([key]) => key !== "total")
    .sort(([a], [b]) => a.localeCompare(b));

  if (months.length < 3) {
    return null; // Need at least 3 months of data for meaningful prediction
  }

  const categoryTotals = months.map(([, transactions]) => {
    const { debits } = calculateGroupTotals(transactions);
    return debits;
  });

  // Calculate category growth rates
  const growthRates = categoryTotals.slice(1).map((total, index) => {
    const previousTotal = categoryTotals[index];
    return ((total - previousTotal) / previousTotal) * 100;
  });

  const averageGrowthRate =
    growthRates.reduce((sum, rate) => sum + rate, 0) / growthRates.length;

  // Predict next month's spending
  const lastMonthTotal = categoryTotals[categoryTotals.length - 1];
  const nextMonthPrediction = lastMonthTotal * (1 + averageGrowthRate / 100);

  return {
    currentAverage:
      categoryTotals.reduce((sum, total) => sum + total, 0) /
      categoryTotals.length,
    averageGrowthRate,
    nextMonthPrediction,
    trend:
      averageGrowthRate > 5
        ? "increasing"
        : averageGrowthRate < -5
          ? "decreasing"
          : "stable",
  };
}
