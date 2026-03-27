import { getCustomMonthPeriods } from "@/lib/transactions/date-utils";

type GroupMonthlySummarySplit = {
  id: string;
  unifiedTransactionId: string;
  transactionDateTime: Date | string | null;
  creditDebitType?: string | null;
  participants: Array<{
    userId: string;
    shareAmountCents: number;
  }>;
};

export interface GroupMonthlySummaryMonth {
  month: string;
  label: string;
  total: number;
  userShare: number;
  expenseTotal: number;
  incomeTotal: number;
  userShareExpense: number;
  userShareIncome: number;
}

export interface GroupMonthlySummaryData {
  monthlyTotals: Array<{ month: string; label: string; total: number }>;
  userShareMonthlyTotals: Array<{
    month: string;
    label: string;
    total: number;
  }>;
  monthlyExpenseTotals: Array<{ month: string; label: string; total: number }>;
  monthlyIncomeTotals: Array<{ month: string; label: string; total: number }>;
  userShareMonthlyExpenseTotals: Array<{
    month: string;
    label: string;
    total: number;
  }>;
  userShareMonthlyIncomeTotals: Array<{
    month: string;
    label: string;
    total: number;
  }>;
}

function normalizeDate(value: Date | string | null): Date | null {
  if (!value) {
    return null;
  }

  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed;
}

function getMonthKeyForDate(
  date: Date,
  periods: ReturnType<typeof getCustomMonthPeriods>
) {
  const match = periods.find(
    period => date >= period.start && date <= period.end
  );
  return match?.key ?? null;
}

export function buildGroupMonthlySummary(params: {
  splits: GroupMonthlySummarySplit[];
  currentUserId: string;
  monthStartDay: number;
  logger?: Pick<Console, "warn">;
}): GroupMonthlySummaryData {
  const { currentUserId, monthStartDay, logger = console } = params;
  const periods = getCustomMonthPeriods(6, monthStartDay);

  const totalsByKey = new Map<
    string,
    {
      totalCents: number;
      userShareCents: number;
      expenseTotalCents: number;
      incomeTotalCents: number;
      userShareExpenseCents: number;
      userShareIncomeCents: number;
    }
  >();

  periods.forEach(period => {
    totalsByKey.set(period.key, {
      totalCents: 0,
      userShareCents: 0,
      expenseTotalCents: 0,
      incomeTotalCents: 0,
      userShareExpenseCents: 0,
      userShareIncomeCents: 0,
    });
  });

  params.splits.forEach(split => {
    const transactionDate = normalizeDate(split.transactionDateTime);
    if (!transactionDate) {
      logger.warn(
        "[buildGroupMonthlySummary] Split missing or invalid transactionDateTime",
        {
          splitId: split.id,
          unifiedTransactionId: split.unifiedTransactionId,
        }
      );
      return;
    }

    const monthKey = getMonthKeyForDate(transactionDate, periods);
    if (!monthKey) {
      return;
    }

    const monthTotals = totalsByKey.get(monthKey);
    if (!monthTotals) {
      return;
    }

    const splitTotalCents = split.participants.reduce((sum, participant) => {
      return sum + participant.shareAmountCents;
    }, 0);
    const currentUserShareCents =
      split.participants.find(
        participant => participant.userId === currentUserId
      )?.shareAmountCents ?? 0;

    if (split.creditDebitType == null) {
      logger.warn("[buildGroupMonthlySummary] Split missing creditDebitType", {
        splitId: split.id,
        unifiedTransactionId: split.unifiedTransactionId,
      });
      return;
    }

    monthTotals.totalCents += splitTotalCents;
    monthTotals.userShareCents += currentUserShareCents;

    const isCreditTransaction = split.creditDebitType === "CREDITO";

    if (!isCreditTransaction) {
      monthTotals.expenseTotalCents += splitTotalCents;
      monthTotals.userShareExpenseCents += Math.max(currentUserShareCents, 0);
      return;
    }

    monthTotals.incomeTotalCents += Math.abs(splitTotalCents);
    monthTotals.userShareIncomeCents += Math.abs(currentUserShareCents);
  });

  const monthlyData: GroupMonthlySummaryMonth[] = periods.map(period => {
    const totals = totalsByKey.get(period.key) ?? {
      totalCents: 0,
      userShareCents: 0,
      expenseTotalCents: 0,
      incomeTotalCents: 0,
      userShareExpenseCents: 0,
      userShareIncomeCents: 0,
    };

    return {
      month: period.start.toISOString(),
      label: period.label,
      total: totals.totalCents / 100,
      userShare: totals.userShareCents / 100,
      expenseTotal: totals.expenseTotalCents / 100,
      incomeTotal: totals.incomeTotalCents / 100,
      userShareExpense: totals.userShareExpenseCents / 100,
      userShareIncome: totals.userShareIncomeCents / 100,
    };
  });

  return {
    monthlyTotals: monthlyData.map(({ month, label, total }) => ({
      month,
      label,
      total,
    })),
    userShareMonthlyTotals: monthlyData.map(({ month, label, userShare }) => ({
      month,
      label,
      total: userShare,
    })),
    monthlyExpenseTotals: monthlyData.map(({ month, label, expenseTotal }) => ({
      month,
      label,
      total: expenseTotal,
    })),
    monthlyIncomeTotals: monthlyData.map(({ month, label, incomeTotal }) => ({
      month,
      label,
      total: incomeTotal,
    })),
    userShareMonthlyExpenseTotals: monthlyData.map(
      ({ month, label, userShareExpense }) => ({
        month,
        label,
        total: userShareExpense,
      })
    ),
    userShareMonthlyIncomeTotals: monthlyData.map(
      ({ month, label, userShareIncome }) => ({
        month,
        label,
        total: userShareIncome,
      })
    ),
  };
}
