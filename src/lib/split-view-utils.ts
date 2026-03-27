import { isValid, parseISO } from "date-fns";
import { normalizeCategoryForDisplay } from "@/lib/categories/category-display";
import { UNCATEGORIZED_LABEL } from "@/lib/constants/category-labels";
import type { UserSplitInfo } from "./api";
import type { UnifiedTransactionCreditDebitType } from "./unified-transactions";

type MonthPeriod = { start: Date; end: Date; key: string };

export type SplitAggregationDataset = "expenses" | "income";

const DATASET_CREDIT_DEBIT_TYPE: Record<
  SplitAggregationDataset,
  UnifiedTransactionCreditDebitType
> = {
  expenses: "DEBITO",
  income: "CREDITO",
};

export interface DisplayAmount {
  /** The primary amount to display (in cents) */
  primary: number;
  /** The secondary amount to display (in cents), shown as "Total: X" */
  secondary?: number;
  /** Whether this transaction has a split */
  hasSplit: boolean;
}

export function getDisplayAmount(
  amountCents: number,
  splitInfo: UserSplitInfo | undefined
): DisplayAmount {
  if (!splitInfo) {
    return {
      primary: amountCents,
      hasSplit: false,
    };
  }

  return {
    primary: splitInfo.userShareAmountCents,
    secondary: splitInfo.totalAmountCents,
    hasSplit: true,
  };
}

export function getEffectiveAmountForAggregation(
  amountCents: number,
  splitInfo: UserSplitInfo | undefined
): number {
  if (!splitInfo) {
    return amountCents;
  }

  return splitInfo.userShareAmountCents;
}

// ============================================================================
// Functions for transforming pre-aggregated data using splits info only
// ============================================================================

/**
 * Groups splits by month (using transactionDate).
 * Returns aggregated split data per month.
 */
function getMonthKeyForDate(date: Date, periods?: MonthPeriod[]): string {
  if (periods) {
    const matchingPeriod = periods.find(
      period => date >= period.start && date <= period.end
    );
    if (matchingPeriod) {
      return matchingPeriod.key;
    }
  }

  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  return `${year}-${String(month).padStart(2, "0")}`;
}

type SplitGroupTotals = {
  totalCents: number;
  userShareCents: number;
  paidByCurrentUserTotalCents: number;
};

function groupSplitsBy<K extends string>(
  splits: UserSplitInfo[],
  getKey: (split: UserSplitInfo) => K | null
): Record<K, SplitGroupTotals> {
  const result = {} as Record<K, SplitGroupTotals>;

  for (const split of splits) {
    const key = getKey(split);
    if (!key) {
      continue;
    }

    if (!result[key]) {
      result[key] = {
        totalCents: 0,
        userShareCents: 0,
        paidByCurrentUserTotalCents: 0,
      };
    }

    result[key].totalCents += split.totalAmountCents;
    result[key].userShareCents += split.userShareAmountCents;
    if (split.paidByCurrentUser) {
      result[key].paidByCurrentUserTotalCents += split.totalAmountCents;
    }
  }

  return result;
}

function groupSplitsByMonth(
  splits: UserSplitInfo[],
  periods?: MonthPeriod[]
): Record<string, SplitGroupTotals> {
  return groupSplitsBy(splits, split => {
    // Extract month from transactionDate (format: "YYYY-MM-DD" or ISO string)
    const date = getSplitDate(split);
    if (!date) {
      if (process.env.NODE_ENV !== "production") {
        console.warn(
          "[groupSplitsByMonth] Split missing/invalid transaction date, excluding from monthly grouping",
          {
            splitId: split.id,
            transactionId: split.unifiedTransactionId,
            transactionDate: split.transactionDate,
            transactionDateTime: split.transactionDateTime,
          }
        );
      }
      return null;
    }
    return getMonthKeyForDate(date, periods);
  });
}

function filterSplitsForDataset(
  splits: UserSplitInfo[],
  dataset: SplitAggregationDataset
): UserSplitInfo[] {
  const expectedType = DATASET_CREDIT_DEBIT_TYPE[dataset];
  return splits.filter(split => split.creditDebitType === expectedType);
}

/**
 * Groups splits by category.
 * Returns aggregated split data per category.
 */
function groupSplitsByCategory(
  splits: UserSplitInfo[]
): Record<string, SplitGroupTotals> {
  return groupSplitsBy(
    splits,
    split => normalizeCategoryForDisplay(split.category || UNCATEGORIZED_LABEL)
  );
}

/**
 * Adjusts pre-aggregated monthly totals based on split shares.
 * This function works without needing individual transactions.
 *
 * Logic:
 * - Subtract splits paid by the current user, add back user's share
 */
export function adjustMonthlyTotalsForSplits(
  monthlyTotals: Array<{ date: string; total: number; label: string }>,
  splits: UserSplitInfo[],
  dataset: SplitAggregationDataset,
  periods?: MonthPeriod[]
): Array<{ date: string; total: number; label: string }> {
  const datasetSplits = filterSplitsForDataset(splits, dataset);

  if (datasetSplits.length === 0) {
    return monthlyTotals;
  }

  const effectivePeriods =
    periods && periods.length === monthlyTotals.length ? periods : undefined;

  if (periods && periods.length !== monthlyTotals.length) {
    console.warn(
      "[adjustMonthlyTotalsForSplits] Period/total length mismatch",
      { periods: periods.length, totals: monthlyTotals.length }
    );
  }

  const splitsByMonth = groupSplitsByMonth(datasetSplits, effectivePeriods);

  return monthlyTotals.map((monthData, index) => {
    const periodKey = effectivePeriods?.[index]?.key;
    const monthKey = periodKey ?? getMonthKeyForDate(new Date(monthData.date));
    const splitData = splitsByMonth[monthKey] || {
      totalCents: 0,
      userShareCents: 0,
      paidByCurrentUserTotalCents: 0,
    };

    const newTotal =
      monthData.total -
      splitData.paidByCurrentUserTotalCents / 100 +
      splitData.userShareCents / 100;

    return {
      ...monthData,
      total: Math.max(0, newTotal), // Ensure non-negative
    };
  });
}

/**
 * Adjusts pre-aggregated category totals based on split shares.
 * This function works without needing individual transactions.
 *
 * Logic:
 * - Subtract splits paid by the current user, add back user's share
 */
export function adjustCategoryTotalsForSplits(
  categories: Array<{ name: string; value: number; percentage: number }>,
  splits: UserSplitInfo[],
  dataset: SplitAggregationDataset
): Array<{ name: string; value: number; percentage: number }> {
  const datasetSplits = filterSplitsForDataset(splits, dataset);

  if (datasetSplits.length === 0) {
    return categories;
  }

  const splitsByCategory = groupSplitsByCategory(datasetSplits);

  let grandTotal = 0;

  // First pass: calculate new values
  const adjustedCategories = categories.map(category => {
    const splitData = splitsByCategory[category.name] || {
      totalCents: 0,
      userShareCents: 0,
      paidByCurrentUserTotalCents: 0,
    };

    let newValue =
      category.value -
      splitData.paidByCurrentUserTotalCents / 100 +
      splitData.userShareCents / 100;

    newValue = Math.max(0, newValue);
    grandTotal += newValue;

    return {
      ...category,
      value: newValue,
    };
  });

  // Some categories may exist only in split data.
  // Add them if they're not already in the list
  for (const [categoryName, splitData] of Object.entries(splitsByCategory)) {
    const existingCategory = adjustedCategories.find(
      c => c.name === categoryName
    );
    if (!existingCategory) {
      const value = splitData.userShareCents / 100;
      grandTotal += value;
      adjustedCategories.push({
        name: categoryName,
        value,
        percentage: 0, // Will be recalculated
      });
    }
  }

  // Second pass: recalculate percentages and filter out zero-value categories
  return adjustedCategories
    .filter(category => category.value > 0)
    .map(category => ({
      ...category,
      percentage:
        grandTotal > 0 ? Math.round((category.value / grandTotal) * 100) : 0,
    }))
    .sort((a, b) => b.value - a.value);
}

/**
 * Adjusts monthly totals for a specific category based on split shares.
 * This function works with pre-aggregated category data and split info only.
 */
export function adjustCategoryMonthlyTotalsForSplits(
  baseMonthlyTotals: Array<{ date: string; total: number; label: string }>,
  splits: UserSplitInfo[],
  dataset: SplitAggregationDataset,
  categoryName: string | null,
  periods?: MonthPeriod[]
): Array<{ date: string; total: number; label: string }> {
  if (categoryName === null) {
    return baseMonthlyTotals;
  }

  const normalizedCategoryName = normalizeCategoryForDisplay(categoryName);
  const splitsForCategory = splits.filter(
    split =>
      normalizeCategoryForDisplay(split.category || UNCATEGORIZED_LABEL) ===
      normalizedCategoryName
  );

  return adjustMonthlyTotalsForSplits(
    baseMonthlyTotals,
    splitsForCategory,
    dataset,
    periods
  );
}

/**
 * Filters splits to only include those within a specific month period.
 */
export function filterSplitsForMonth(
  splits: UserSplitInfo[],
  periodStart: Date,
  periodEnd: Date
): UserSplitInfo[] {
  return splits.filter(split => {
    const splitDate = getSplitDate(split);
    if (!splitDate) {
      if (process.env.NODE_ENV !== "production") {
        console.warn(
          "[filterSplitsForMonth] Split missing/invalid transaction date, excluding from month filter",
          {
            splitId: split.id,
            transactionId: split.unifiedTransactionId,
            transactionDate: split.transactionDate,
            transactionDateTime: split.transactionDateTime,
          }
        );
      }
      return false;
    }
    return splitDate >= periodStart && splitDate <= periodEnd;
  });
}

function getSplitDate(split: UserSplitInfo): Date | null {
  const dateStr = split.transactionDate || split.transactionDateTime;
  if (!dateStr) {
    return null;
  }

  const parsed =
    typeof dateStr === "string" ? parseISO(dateStr) : new Date(dateStr);
  return isValid(parsed) ? parsed : null;
}
