import { SerializedTransaction } from "../../serializers/transaction";
import { groupByDay, groupByWeek } from "../grouping/time-based";
import { calculateGroupTotals } from "./calculations";
import { formatDateForDisplay } from "../date-utils";

export function getAverageExpensesByDayOfWeek(
  transactions: SerializedTransaction[],
) {
  const grouped = groupByDay(transactions);
  const dayTotals = Object.entries(grouped)
    .filter(([key]) => key !== "total")
    .map(([date, transactions]) => {
      const { debits } = calculateGroupTotals(transactions);
      return {
        date,
        dayOfWeek: new Date(date).getDay(),
        total: debits,
      };
    });

  const dayAverages = Array.from({ length: 7 }, (_, day) => {
    const dayTransactions = dayTotals.filter((t) => t.dayOfWeek === day);
    const total = dayTransactions.reduce((sum, t) => sum + t.total, 0);
    return {
      day,
      average: dayTransactions.length > 0 ? total / dayTransactions.length : 0,
      count: dayTransactions.length,
    };
  });

  return dayAverages;
}

export function getAverageExpensesByDayOfMonth(
  transactions: SerializedTransaction[],
) {
  const grouped = groupByDay(transactions);
  const dayTotals = Object.entries(grouped)
    .filter(([key]) => key !== "total")
    .map(([date, transactions]) => {
      const { debits } = calculateGroupTotals(transactions);
      return {
        date,
        dayOfMonth: new Date(date).getDate(),
        total: debits,
      };
    });

  const dayAverages = Array.from({ length: 31 }, (_, day) => {
    const dayTransactions = dayTotals.filter((t) => t.dayOfMonth === day + 1);
    const total = dayTransactions.reduce((sum, t) => sum + t.total, 0);
    return {
      day: day + 1,
      average: dayTransactions.length > 0 ? total / dayTransactions.length : 0,
      count: dayTransactions.length,
    };
  });

  return dayAverages;
}

export function getWeekByWeekProgression(
  transactions: SerializedTransaction[],
) {
  const grouped = groupByWeek(transactions);
  const weekTotals = Object.entries(grouped)
    .filter(([key]) => key !== "total")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, transactions]) => {
      const { debits } = calculateGroupTotals(transactions);
      return {
        week,
        total: debits,
        formattedDate: formatDateForDisplay(new Date(transactions[0].dateTime)),
      };
    });

  return weekTotals;
}

export function getDayOfWeekProgression(transactions: SerializedTransaction[]) {
  const grouped = groupByDay(transactions);
  const dayTotals = Object.entries(grouped)
    .filter(([key]) => key !== "total")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, transactions]) => {
      const { debits } = calculateGroupTotals(transactions);
      return {
        date,
        total: debits,
        dayOfWeek: new Date(date).getDay(),
        formattedDate: formatDateForDisplay(new Date(date)),
      };
    });

  return dayTotals;
}
