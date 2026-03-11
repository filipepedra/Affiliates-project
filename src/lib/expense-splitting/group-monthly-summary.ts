import { getCustomMonthPeriods } from "@/lib/transactions/date-utils";

type GroupMonthlySummarySplit = {
  id: string;
  unifiedTransactionId: string;
  transactionDateTime: Date | string | null;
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
}

export interface GroupMonthlySummaryData {
  monthlyTotals: Array<{ month: string; label: string; total: number }>;
  userShareMonthlyTotals: Array<{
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
    }
  >();

  periods.forEach(period => {
    totalsByKey.set(period.key, {
      totalCents: 0,
      userShareCents: 0,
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

    monthTotals.totalCents += splitTotalCents;
    monthTotals.userShareCents += currentUserShareCents;
  });

  const monthlyData: GroupMonthlySummaryMonth[] = periods.map(period => {
    const totals = totalsByKey.get(period.key) ?? {
      totalCents: 0,
      userShareCents: 0,
    };

    return {
      month: period.start.toISOString(),
      label: period.label,
      total: totals.totalCents / 100,
      userShare: totals.userShareCents / 100,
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
  };
}
