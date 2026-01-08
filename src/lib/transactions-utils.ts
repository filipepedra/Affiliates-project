import { SerializedTransaction } from "./serializers/transaction";
import {
  format,
  getWeek,
  subDays,
  isWithinInterval,
  differenceInDays,
  addMonths,
} from "date-fns";
import { ptBR } from "date-fns/locale";

type GroupedTransactions = {
  [key: string]: SerializedTransaction[];
  total: SerializedTransaction[];
};

// Helper to format date to YYYY-MM-DD
const formatDate = (date: Date): string => {
  return format(date, "yyyy-MM-dd");
};

// Helper to get week number
const getWeekNumber = (date: Date): string => {
  const week = getWeek(date, { locale: ptBR });
  return format(date, `yyyy-'W'${week.toString().padStart(2, "0")}`);
};

// Helper to get month key
const getMonthKey = (date: Date): string => {
  return format(date, "yyyy-MM");
};

// Helper to get quarter key
const getQuarterKey = (date: Date): string => {
  return format(date, "yyyy-'Q'q");
};

// Group transactions by day
export function groupByDay(
  transactions: SerializedTransaction[]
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

// Group transactions by week
export function groupByWeek(
  transactions: SerializedTransaction[]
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

// Group transactions by month
export function groupByMonth(
  transactions: SerializedTransaction[]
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

// Group transactions by account
export function groupByAccount(
  transactions: SerializedTransaction[]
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

// Group transactions by type (CREDITO/DEBITO)
export function groupByType(
  transactions: SerializedTransaction[]
): GroupedTransactions {
  return transactions.reduce((acc, transaction) => {
    const key = transaction.creditDebitType;

    if (!acc[key]) {
      acc[key] = [];
    }
    acc[key].push(transaction);
    acc.total = transactions;

    return acc;
  }, {} as GroupedTransactions);
}

// Group transactions by counterparty document
export function groupByCounterparty(
  transactions: SerializedTransaction[]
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

// Group transactions by currency
export function groupByCurrency(
  transactions: SerializedTransaction[]
): GroupedTransactions {
  return transactions.reduce((acc, transaction) => {
    const key = transaction.currency;

    if (!acc[key]) {
      acc[key] = [];
    }
    acc[key].push(transaction);
    acc.total = transactions;

    return acc;
  }, {} as GroupedTransactions);
}

// Additional useful grouping functions:

// Group transactions by payment type
export function groupByPaymentType(
  transactions: SerializedTransaction[]
): GroupedTransactions {
  return transactions.reduce((acc, transaction) => {
    const key = transaction.paymentType;

    if (!acc[key]) {
      acc[key] = [];
    }
    acc[key].push(transaction);
    acc.total = transactions;

    return acc;
  }, {} as GroupedTransactions);
}

// Group transactions by counterparty bank
export function groupByCounterpartyBank(
  transactions: SerializedTransaction[]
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

// Group transactions by transaction type
export function groupByTransactionType(
  transactions: SerializedTransaction[]
): GroupedTransactions {
  return transactions.reduce((acc, transaction) => {
    const key = transaction.type;

    if (!acc[key]) {
      acc[key] = [];
    }
    acc[key].push(transaction);
    acc.total = transactions;

    return acc;
  }, {} as GroupedTransactions);
}

// Helper function to calculate totals for a group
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

// Helper function to sort groups by date (for time-based groupings)
export function sortGroupsByDate(groups: GroupedTransactions) {
  return Object.entries(groups)
    .filter(([key]) => key !== "total")
    .sort(([a], [b]) => b.localeCompare(a))
    .reduce((acc, [key, value]) => {
      acc[key] = value;
      return acc;
    }, {} as GroupedTransactions);
}

// Helper function to get date range for a group
export function getDateRange(transactions: SerializedTransaction[]) {
  if (transactions.length === 0) return null;

  const dates = transactions.map(t => new Date(t.dateTime));
  return {
    start: new Date(Math.min(...dates.map(d => d.getTime()))),
    end: new Date(Math.max(...dates.map(d => d.getTime()))),
  };
}

// Helper function to get most frequent counterparties
export function getMostFrequentCounterparties(
  transactions: SerializedTransaction[],
  limit = 10
) {
  const grouped = groupByCounterparty(transactions);
  return Object.entries(grouped)
    .filter(([key]) => key !== "total")
    .map(([key, value]) => ({
      document: key,
      count: value.length,
      total: calculateGroupTotals(value).total,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

// Helper function to get spending patterns by day of week
export function getSpendingPatternsByDay(
  transactions: SerializedTransaction[]
) {
  const patterns = transactions.reduce(
    (acc, transaction) => {
      const date = new Date(transaction.dateTime);
      const day = date.getDay();
      const amount =
        transaction.creditDebitType === "DEBITO"
          ? (transaction.amount ?? 0)
          : 0;

      if (!acc[day]) {
        acc[day] = { count: 0, total: 0 };
      }
      acc[day].count++;
      acc[day].total += amount;

      return acc;
    },
    {} as Record<number, { count: number; total: number }>
  );

  return Object.entries(patterns).map(([day, data]) => ({
    day: parseInt(day),
    count: data.count,
    total: data.total,
    average: data.total / data.count,
  }));
}

// Get transactions within a date range
export function getTransactionsInRange(
  transactions: SerializedTransaction[],
  start: Date,
  end: Date
): SerializedTransaction[] {
  return transactions.filter(transaction => {
    const date = new Date(transaction.dateTime);
    return isWithinInterval(date, { start, end });
  });
}

// Get transactions from last N days
export function getRecentTransactions(
  transactions: SerializedTransaction[],
  days: number
): SerializedTransaction[] {
  const end = new Date();
  const start = subDays(end, days);
  return getTransactionsInRange(transactions, start, end);
}

// Group transactions by quarter
export function groupByQuarter(
  transactions: SerializedTransaction[]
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

// Calculate running balance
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
        transactions: [] as (SerializedTransaction & {
          runningBalance: number;
        })[],
      }
    );
}

// Get largest transactions
export function getLargestTransactions(
  transactions: SerializedTransaction[],
  limit: number
): SerializedTransaction[] {
  return [...transactions]
    .sort((a, b) => Math.abs(b.amount ?? 0) - Math.abs(a.amount ?? 0))
    .slice(0, limit);
}

// Calculate average transaction amount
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

// Find recurring transactions
export function findRecurringTransactions(
  transactions: SerializedTransaction[]
) {
  const grouped = groupByCounterparty(transactions);
  const recurring: {
    document: string;
    transactions: SerializedTransaction[];
    frequency: "daily" | "weekly" | "monthly" | "quarterly";
  }[] = [];

  Object.entries(grouped)
    .filter(([key]) => key !== "total")
    .forEach(([document, transactions]) => {
      if (transactions.length < 2) return;

      // Sort transactions by date
      const sortedTransactions = [...transactions].sort(
        (a, b) =>
          new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime()
      );

      // Check for patterns
      const firstTransaction = sortedTransactions[0];
      const lastTransaction = sortedTransactions[sortedTransactions.length - 1];
      const daysBetween = differenceInDays(
        new Date(lastTransaction.dateTime),
        new Date(firstTransaction.dateTime)
      );

      // Determine frequency
      let frequency: "daily" | "weekly" | "monthly" | "quarterly";
      if (daysBetween <= 7) {
        frequency = "daily";
      } else if (daysBetween <= 30) {
        frequency = "weekly";
      } else if (daysBetween <= 90) {
        frequency = "monthly";
      } else {
        frequency = "quarterly";
      }

      // Check if transactions follow the pattern
      const isRecurring = sortedTransactions.every((transaction, index) => {
        if (index === 0) return true;
        const prevTransaction = sortedTransactions[index - 1];
        const daysDiff = differenceInDays(
          new Date(transaction.dateTime),
          new Date(prevTransaction.dateTime)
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

// Get transaction frequency by counterparty
export function getTransactionFrequency(
  transactions: SerializedTransaction[]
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
          new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime()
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
          new Date(prevTransaction.dateTime)
        );

        if (daysDiff <= 1) frequency.daily++;
        if (daysDiff <= 7) frequency.weekly++;
        if (daysDiff <= 30) frequency.monthly++;
        if (daysDiff <= 90) frequency.quarterly++;
      });

      return { document, frequency };
    });
}

// Format transactions for CSV export
export function formatTransactionsForCSV(
  transactions: SerializedTransaction[]
) {
  const headers = [
    "Data",
    "Descrição",
    "Tipo",
    "Forma de Pagamento",
    "Valor",
    "Moeda",
    "Contraparte",
    "Banco da Contraparte",
  ];

  const rows = transactions.map(transaction => [
    format(new Date(transaction.dateTime), "dd/MM/yyyy", { locale: ptBR }),
    transaction.name,
    transaction.type,
    transaction.paymentType,
    (transaction.amount ?? 0).toFixed(2),
    transaction.currency,
    transaction?.counterparty?.document?.number,
    transaction?.counterparty?.account?.bankCode,
  ]);

  return [headers, ...rows].map(row => row.join(",")).join("\n");
}

// Format transactions for PDF report
export function formatTransactionsForPDF(
  transactions: SerializedTransaction[]
) {
  const dateRange = getDateRange(transactions);
  const totals = calculateGroupTotals(transactions);
  const byType = groupByType(transactions);
  const byMonth = groupByMonth(transactions);
  const mostFrequent = getMostFrequentCounterparties(transactions, 5);

  return {
    dateRange,
    summary: {
      total: totals.total,
      credits: totals.credits,
      debits: totals.debits,
      transactionCount: transactions.length,
    },
    byType: {
      credits: byType["CREDITO"]?.length ?? 0,
      debits: byType["DEBITO"]?.length ?? 0,
    },
    byMonth: Object.entries(byMonth)
      .filter(([key]) => key !== "total")
      .map(([month, transactions]) => ({
        month,
        ...calculateGroupTotals(transactions),
      })),
    mostFrequentCounterparties: mostFrequent,
  };
}

// Get average expenses by day of week
export function getAverageExpensesByDayOfWeek(
  transactions: SerializedTransaction[]
) {
  const grouped = transactions.reduce(
    (acc, transaction) => {
      if (transaction.creditDebitType !== "DEBITO") return acc;

      const date = new Date(transaction.dateTime);
      const dayOfWeek = date.getDay();

      if (!acc[dayOfWeek]) {
        acc[dayOfWeek] = { total: 0, count: 0 };
      }
      acc[dayOfWeek].total += transaction.amount ?? 0;
      acc[dayOfWeek].count++;

      return acc;
    },
    {} as Record<number, { total: number; count: number }>
  );

  return Object.entries(grouped).map(([day, data]) => ({
    day: parseInt(day),
    average: data.total / data.count,
    total: data.total,
    count: data.count,
  }));
}

// Get average expenses by day of month
export function getAverageExpensesByDayOfMonth(
  transactions: SerializedTransaction[]
) {
  const grouped = transactions.reduce(
    (acc, transaction) => {
      if (transaction.creditDebitType !== "DEBITO") return acc;

      const date = new Date(transaction.dateTime);
      const dayOfMonth = date.getDate();

      if (!acc[dayOfMonth]) {
        acc[dayOfMonth] = { total: 0, count: 0 };
      }
      acc[dayOfMonth].total += transaction.amount ?? 0;
      acc[dayOfMonth].count++;

      return acc;
    },
    {} as Record<number, { total: number; count: number }>
  );

  return Object.entries(grouped).map(([day, data]) => ({
    day: parseInt(day),
    average: data.total / data.count,
    total: data.total,
    count: data.count,
  }));
}

// Get week-by-week expense progression
export function getWeekByWeekProgression(
  transactions: SerializedTransaction[]
) {
  const grouped = transactions.reduce(
    (acc, transaction) => {
      if (transaction.creditDebitType !== "DEBITO") return acc;

      const date = new Date(transaction.dateTime);
      const weekKey = getWeekNumber(date);

      if (!acc[weekKey]) {
        acc[weekKey] = { total: 0, count: 0 };
      }
      acc[weekKey].total += transaction.amount ?? 0;
      acc[weekKey].count++;

      return acc;
    },
    {} as Record<string, { total: number; count: number }>
  );

  return Object.entries(grouped)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, data], index, array) => {
      const previousWeek = index > 0 ? array[index - 1][1] : null;
      const change = previousWeek
        ? ((data.total - previousWeek.total) / previousWeek.total) * 100
        : 0;

      return {
        week,
        total: data.total,
        count: data.count,
        average: data.total / data.count,
        change,
        changeDirection:
          change > 0 ? "increase" : change < 0 ? "decrease" : "stable",
      };
    });
}

// Get day-of-week progression across weeks
export function getDayOfWeekProgression(transactions: SerializedTransaction[]) {
  const grouped = transactions.reduce(
    (acc, transaction) => {
      if (transaction.creditDebitType !== "DEBITO") return acc;

      const date = new Date(transaction.dateTime);
      const weekKey = getWeekNumber(date);
      const dayOfWeek = date.getDay();

      if (!acc[weekKey]) {
        acc[weekKey] = {};
      }
      if (!acc[weekKey][dayOfWeek]) {
        acc[weekKey][dayOfWeek] = { total: 0, count: 0 };
      }

      acc[weekKey][dayOfWeek].total += transaction.amount ?? 0;
      acc[weekKey][dayOfWeek].count++;

      return acc;
    },
    {} as Record<string, Record<number, { total: number; count: number }>>
  );

  return Object.entries(grouped)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, days], weekIndex, weekArray) => {
      const previousWeek = weekIndex > 0 ? weekArray[weekIndex - 1][1] : null;

      return {
        week,
        days: Object.entries(days).map(([day, data]) => {
          const previousDay = previousWeek?.[parseInt(day)];
          const change = previousDay
            ? ((data.total - previousDay.total) / previousDay.total) * 100
            : 0;

          return {
            day: parseInt(day),
            total: data.total,
            count: data.count,
            average: data.total / data.count,
            change,
            changeDirection:
              change > 0 ? "increase" : change < 0 ? "decrease" : "stable",
          };
        }),
      };
    });
}

// Additional useful functions:

// Get expense categories by amount
export function getExpenseCategoriesByAmount(
  transactions: SerializedTransaction[]
) {
  const grouped = transactions.reduce(
    (acc, transaction) => {
      if (transaction.creditDebitType !== "DEBITO") return acc;

      const type = transaction.type;
      if (!acc[type]) {
        acc[type] = { total: 0, count: 0 };
      }
      acc[type].total += transaction.amount ?? 0;
      acc[type].count++;

      return acc;
    },
    {} as Record<string, { total: number; count: number }>
  );

  return Object.entries(grouped)
    .map(([type, data]) => ({
      type,
      total: data.total,
      count: data.count,
      average: data.total / data.count,
      percentage:
        (data.total / calculateGroupTotals(transactions).debits) * 100,
    }))
    .sort((a, b) => b.total - a.total);
}

// Get expense patterns by payment type
export function getExpensePatternsByPaymentType(
  transactions: SerializedTransaction[]
) {
  const grouped = transactions.reduce(
    (acc, transaction) => {
      if (transaction.creditDebitType !== "DEBITO") return acc;

      const paymentType = transaction.paymentType;
      if (!acc[paymentType]) {
        acc[paymentType] = { total: 0, count: 0 };
      }
      acc[paymentType].total += transaction.amount ?? 0;
      acc[paymentType].count++;

      return acc;
    },
    {} as Record<string, { total: number; count: number }>
  );

  return Object.entries(grouped)
    .map(([paymentType, data]) => ({
      paymentType,
      total: data.total,
      count: data.count,
      average: data.total / data.count,
      percentage:
        (data.total / calculateGroupTotals(transactions).debits) * 100,
    }))
    .sort((a, b) => b.total - a.total);
}

// Get expense trends by month
export function getExpenseTrendsByMonth(transactions: SerializedTransaction[]) {
  const grouped = transactions.reduce(
    (acc, transaction) => {
      if (transaction.creditDebitType !== "DEBITO") return acc;

      const date = new Date(transaction.dateTime);
      const monthKey = getMonthKey(date);

      if (!acc[monthKey]) {
        acc[monthKey] = { total: 0, count: 0 };
      }
      acc[monthKey].total += transaction.amount ?? 0;
      acc[monthKey].count++;

      return acc;
    },
    {} as Record<string, { total: number; count: number }>
  );

  return Object.entries(grouped)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, data], index, array) => {
      const previousMonth = index > 0 ? array[index - 1][1] : null;
      const change = previousMonth
        ? ((data.total - previousMonth.total) / previousMonth.total) * 100
        : 0;

      return {
        month,
        total: data.total,
        count: data.count,
        average: data.total / data.count,
        change,
        changeDirection:
          change > 0 ? "increase" : change < 0 ? "decrease" : "stable",
      };
    });
}

// Get expense summary by counterparty
export function getExpenseSummaryByCounterparty(
  transactions: SerializedTransaction[]
) {
  const grouped = transactions.reduce(
    (acc, transaction) => {
      if (transaction.creditDebitType !== "DEBITO") return acc;

      const counterparty = transaction?.counterparty?.document?.number;
      if (!counterparty) {
        return acc;
      }

      if (!acc[counterparty]) {
        acc[counterparty] = { total: 0, count: 0, lastTransaction: null };
      }
      acc[counterparty].total += transaction.amount ?? 0;
      acc[counterparty].count++;

      const currentDate = new Date(transaction.dateTime);
      if (
        !acc[counterparty].lastTransaction ||
        currentDate > acc[counterparty].lastTransaction
      ) {
        acc[counterparty].lastTransaction = currentDate;
      }

      return acc;
    },
    {} as Record<
      string,
      { total: number; count: number; lastTransaction: Date | null }
    >
  );

  return Object.entries(grouped)
    .map(([counterparty, data]) => ({
      counterparty,
      total: data.total,
      count: data.count,
      average: data.total / data.count,
      lastTransaction: data.lastTransaction,
      percentage:
        (data.total / calculateGroupTotals(transactions).debits) * 100,
    }))
    .sort((a, b) => b.total - a.total);
}

// Budget Analysis Functions

type Budget = {
  category: string;
  amount: number;
  period: "monthly" | "quarterly" | "yearly";
};

// Compare expenses against monthly budgets
export function compareExpensesAgainstBudget(
  transactions: SerializedTransaction[],
  budgets: Budget[]
) {
  const currentMonth = format(new Date(), "yyyy-MM");
  const monthlyExpenses = groupByMonth(transactions)[currentMonth] || [];
  const categoryExpenses = getExpenseCategoriesByAmount(monthlyExpenses);

  return budgets.map(budget => {
    const categoryExpense = categoryExpenses.find(
      exp => exp.type === budget.category
    );
    const spent = categoryExpense?.total || 0;
    const remaining = budget.amount - spent;
    const percentageUsed = (spent / budget.amount) * 100;

    return {
      category: budget.category,
      budget: budget.amount,
      spent,
      remaining,
      percentageUsed,
      status:
        percentageUsed >= 100
          ? "over"
          : percentageUsed >= 80
            ? "warning"
            : "good",
    };
  });
}

// Track category-specific budget limits
export function trackCategoryBudgetLimits(
  transactions: SerializedTransaction[],
  budgets: Budget[]
) {
  const categoryExpenses = getExpenseCategoriesByAmount(transactions);

  return categoryExpenses
    .map(expense => {
      const budget = budgets.find(b => b.category === expense.type);
      if (!budget) return null;

      const spent = expense.total;
      const remaining = budget.amount - spent;
      const percentageUsed = (spent / budget.amount) * 100;

      return {
        category: expense.type,
        budget: budget.amount,
        spent,
        remaining,
        percentageUsed,
        status:
          percentageUsed >= 100
            ? "over"
            : percentageUsed >= 80
              ? "warning"
              : "good",
      };
    })
    .filter(Boolean);
}

// Predictive Analysis Functions

// Forecast future expenses based on historical patterns
export function forecastFutureExpenses(
  transactions: SerializedTransaction[],
  monthsAhead: number = 3
) {
  const monthlyTrends = getExpenseTrendsByMonth(transactions);
  const lastMonth = monthlyTrends[monthlyTrends.length - 1];

  if (!lastMonth) return null;

  const forecast = [];
  let currentAmount = lastMonth.total;
  const currentGrowth = lastMonth.change / 100;

  for (let i = 0; i < monthsAhead; i++) {
    currentAmount *= 1 + currentGrowth;
    forecast.push({
      month: format(addMonths(new Date(), i + 1), "yyyy-MM"),
      predictedAmount: currentAmount,
      growthRate: currentGrowth * 100,
    });
  }

  return forecast;
}

// Identify potential upcoming large expenses
export function identifyUpcomingLargeExpenses(
  transactions: SerializedTransaction[],
  threshold: number = 1000
) {
  const recurringTransactions = findRecurringTransactions(transactions);
  const largeTransactions = getLargestTransactions(transactions, 10);

  const potentialExpenses = recurringTransactions
    .filter(rec => {
      const lastTransaction = rec.transactions[rec.transactions.length - 1];
      return (lastTransaction.amount ?? 0) >= threshold;
    })
    .map(rec => ({
      document: rec.document,
      frequency: rec.frequency,
      lastAmount: rec.transactions[rec.transactions.length - 1].amount ?? 0,
      lastDate: new Date(
        rec.transactions[rec.transactions.length - 1].dateTime
      ),
    }));

  return {
    recurringLargeExpenses: potentialExpenses,
    historicalLargeTransactions: largeTransactions,
  };
}

// Savings Analysis Functions

// Track potential savings opportunities
export function identifySavingsOpportunities(
  transactions: SerializedTransaction[]
) {
  const categoryExpenses = getExpenseCategoriesByAmount(transactions);
  const paymentPatterns = getExpensePatternsByPaymentType(transactions);

  // Identify categories with highest spending
  const highSpendingCategories = categoryExpenses
    .filter(exp => exp.percentage > 20) // Categories with >20% of total spending
    .map(exp => ({
      category: exp.type,
      currentSpending: exp.total,
      percentage: exp.percentage,
      suggestion: "Consider reviewing spending in this category",
    }));

  // Identify payment methods with higher costs
  const paymentMethodAnalysis = paymentPatterns
    .filter(pat => pat.paymentType.includes("CREDITO")) // Focus on credit transactions
    .map(pat => ({
      paymentType: pat.paymentType,
      currentSpending: pat.total,
      percentage: pat.percentage,
      suggestion: "Consider using debit or PIX for lower fees",
    }));

  return {
    highSpendingCategories,
    paymentMethodAnalysis,
  };
}

// Track savings goals progress
export function trackSavingsGoals(
  transactions: SerializedTransaction[],
  savingsGoal: number
) {
  const monthlyExpenses = getExpenseTrendsByMonth(transactions);
  const currentMonth = monthlyExpenses[monthlyExpenses.length - 1];

  if (!currentMonth) return null;

  const totalExpenses = currentMonth.total;
  const potentialSavings = savingsGoal - totalExpenses;
  const progress = (totalExpenses / savingsGoal) * 100;

  return {
    currentSpending: totalExpenses,
    savingsGoal,
    potentialSavings,
    progress,
    status: progress >= 100 ? "over" : progress >= 80 ? "warning" : "good",
  };
}

// Merchant Analysis Functions

// Track spending by merchant category
export function analyzeMerchantSpending(transactions: SerializedTransaction[]) {
  const counterpartySummary = getExpenseSummaryByCounterparty(transactions);

  return counterpartySummary.map(merchant => ({
    merchant: merchant.counterparty,
    totalSpent: merchant.total,
    transactionCount: merchant.count,
    averageTransaction: merchant.average,
    lastTransaction: merchant.lastTransaction,
    percentageOfTotal: merchant.percentage,
  }));
}

// Identify preferred merchants
export function identifyPreferredMerchants(
  transactions: SerializedTransaction[],
  minTransactions: number = 3
) {
  const counterpartySummary = getExpenseSummaryByCounterparty(transactions);

  return counterpartySummary
    .filter(merchant => merchant.count >= minTransactions)
    .map(merchant => ({
      merchant: merchant.counterparty,
      frequency: merchant.count,
      totalSpent: merchant.total,
      averageTransaction: merchant.average,
      lastTransaction: merchant.lastTransaction,
    }));
}

// Payment Method Analysis Functions

// Compare costs by payment method
export function analyzePaymentMethodCosts(
  transactions: SerializedTransaction[]
) {
  const paymentPatterns = getExpensePatternsByPaymentType(transactions);

  return paymentPatterns.map(pattern => ({
    paymentType: pattern.paymentType,
    totalSpent: pattern.total,
    transactionCount: pattern.count,
    averageTransaction: pattern.average,
    percentageOfTotal: pattern.percentage,
  }));
}

// Track payment method preferences
export function trackPaymentMethodPreferences(
  transactions: SerializedTransaction[]
) {
  const paymentPatterns = getExpensePatternsByPaymentType(transactions);
  const totalTransactions = transactions.length;

  return paymentPatterns.map(pattern => ({
    paymentType: pattern.paymentType,
    usageCount: pattern.count,
    usagePercentage: (pattern.count / totalTransactions) * 100,
    totalAmount: pattern.total,
    averageAmount: pattern.average,
  }));
}

// Analyze payment method trends
export function analyzePaymentMethodTrends(
  transactions: SerializedTransaction[]
) {
  const monthlyTrends = getExpenseTrendsByMonth(transactions);
  const paymentPatterns = getExpensePatternsByPaymentType(transactions);

  return {
    monthlyTrends: monthlyTrends.map(month => ({
      month: month.month,
      total: month.total,
      change: month.change,
      changeDirection: month.changeDirection,
    })),
    paymentMethodDistribution: paymentPatterns.map(pattern => ({
      paymentType: pattern.paymentType,
      percentage: pattern.percentage,
      total: pattern.total,
    })),
  };
}
