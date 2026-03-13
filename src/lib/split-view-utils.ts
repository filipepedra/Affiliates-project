import { isValid, parseISO } from "date-fns";
import { UNCATEGORIZED_LABEL } from "@/lib/constants/category-labels";
import type { UserSplitInfo } from "./api";
import type { UnifiedTransactionCreditDebitType } from "./unified-transactions";

type MonthPeriod = { start: Date; end: Date; key: string };

export type SplitViewMode = "mine" | "shared" | "mine-and-shared";
export type SplitAggregationDataset = "expenses" | "income";

export const SPLIT_VIEW_MODE_LABELS: Record<SplitViewMode, string> = {
  mine: "Meus",
  shared: "Divididos",
  "mine-and-shared": "Ambos",
};

export const DEFAULT_SPLIT_VIEW_MODE: SplitViewMode = "mine-and-shared";

const DATASET_CREDIT_DEBIT_TYPE: Record<
  SplitAggregationDataset,
  UnifiedTransactionCreditDebitType
> = {
  expenses: "DEBITO",
  income: "CREDITO",
};

/**
 * Determines if a transaction should be shown based on the split view mode.
 *
 * Mode behaviors:
 * - "mine": Show only transactions without splits (user's own expenses)
 * - "shared": Show only transactions that have been split
 * - "mine-and-shared": Show all transactions (both split and non-split)
 */
export function shouldShowTransaction(
  hasSplit: boolean,
  mode: SplitViewMode
): boolean {
  switch (mode) {
    case "mine":
      // Only show transactions without splits
      return !hasSplit;
    case "shared":
      // Only show transactions with splits
      return hasSplit;
    case "mine-and-shared":
      // Show all transactions
      return true;
    default:
      return true;
  }
}

export interface DisplayAmount {
  /** The primary amount to display (in cents) */
  primary: number;
  /** The secondary amount to display (in cents), shown as "Total: X" */
  secondary?: number;
  /** Whether this transaction has a split */
  hasSplit: boolean;
}

/**
 * Calculates the display amounts for a transaction based on the split view mode.
 *
 * Mode behaviors:
 * - "mine": Full amount (no split info shown)
 * - "shared": Full amount (total value of the split)
 * - "mine-and-shared": User's share as primary, total as secondary
 */
export function getDisplayAmount(
  amountCents: number,
  splitInfo: UserSplitInfo | undefined,
  mode: SplitViewMode
): DisplayAmount {
  if (!splitInfo) {
    return {
      primary: amountCents,
      hasSplit: false,
    };
  }

  switch (mode) {
    case "mine":
      // Shouldn't happen (filtered out), but return full amount
      return {
        primary: amountCents,
        hasSplit: true,
      };
    case "shared":
      // Show total amount (full value of split expense)
      return {
        primary: splitInfo.totalAmountCents,
        hasSplit: true,
      };
    case "mine-and-shared":
      // Show user's share as primary, total as secondary
      return {
        primary: splitInfo.userShareAmountCents,
        secondary: splitInfo.totalAmountCents,
        hasSplit: true,
      };
    default:
      return {
        primary: amountCents,
        hasSplit: !!splitInfo,
      };
  }
}

/**
 * Calculates the effective amount for aggregation purposes (totals, categories).
 *
 * Mode behaviors:
 * - "mine": Full amount for non-split transactions, 0 for split (filtered out)
 * - "shared": Full amount for split transactions, 0 for non-split (filtered out)
 * - "mine-and-shared": Full amount for non-split, user's share for split
 */
export function getEffectiveAmountForAggregation(
  amountCents: number,
  splitInfo: UserSplitInfo | undefined,
  mode: SplitViewMode
): number {
  const hasSplit = !!splitInfo;

  if (!shouldShowTransaction(hasSplit, mode)) {
    return 0;
  }

  if (!splitInfo) {
    return amountCents;
  }

  switch (mode) {
    case "shared":
      // In shared mode, use full amount
      return splitInfo.totalAmountCents;
    case "mine-and-shared":
      // In combined mode, use user's share
      return splitInfo.userShareAmountCents;
    default:
      return amountCents;
  }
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
    split => (split.category || UNCATEGORIZED_LABEL) as string
  );
}

/**
 * Adjusts pre-aggregated monthly totals based on split mode.
 * This function works without needing individual transactions.
 *
 * Logic:
 * - "mine": Subtract all split totals (splits are hidden in this mode)
 * - "shared": Return ONLY the split totals (regular expenses hidden)
 * - "mine-and-shared": Subtract split totals, add back user's share
 */
export function adjustMonthlyTotalsForSplitMode(
  monthlyTotals: Array<{ date: string; total: number; label: string }>,
  splits: UserSplitInfo[],
  mode: SplitViewMode,
  dataset: SplitAggregationDataset,
  periods?: MonthPeriod[]
): Array<{ date: string; total: number; label: string }> {
  const datasetSplits = filterSplitsForDataset(splits, dataset);

  if (datasetSplits.length === 0) {
    // No splits - in "mine" mode, return as-is; in "shared" mode, return zeros
    if (mode === "shared") {
      return monthlyTotals.map(m => ({ ...m, total: 0 }));
    }
    return monthlyTotals;
  }

  const effectivePeriods =
    periods && periods.length === monthlyTotals.length ? periods : undefined;

  if (periods && periods.length !== monthlyTotals.length) {
    console.warn(
      "[adjustMonthlyTotalsForSplitMode] Period/total length mismatch",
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

    let newTotal: number;

    switch (mode) {
      case "mine":
        // Subtract only splits paid by the current user
        newTotal =
          monthData.total - splitData.paidByCurrentUserTotalCents / 100;
        break;
      case "shared":
        // Only show split totals
        newTotal = splitData.totalCents / 100;
        break;
      case "mine-and-shared":
        // Subtract splits paid by the current user, add back user's share
        newTotal =
          monthData.total -
          splitData.paidByCurrentUserTotalCents / 100 +
          splitData.userShareCents / 100;
        break;
      default:
        newTotal = monthData.total;
    }

    return {
      ...monthData,
      total: Math.max(0, newTotal), // Ensure non-negative
    };
  });
}

/**
 * Adjusts pre-aggregated category totals based on split mode.
 * This function works without needing individual transactions.
 *
 * Logic:
 * - "mine": Subtract split totals from each category
 * - "shared": Return ONLY the split totals per category
 * - "mine-and-shared": Subtract split totals, add back user's share
 */
export function adjustCategoryTotalsForSplitMode(
  categories: Array<{ name: string; value: number; percentage: number }>,
  splits: UserSplitInfo[],
  mode: SplitViewMode,
  dataset: SplitAggregationDataset
): Array<{ name: string; value: number; percentage: number }> {
  const datasetSplits = filterSplitsForDataset(splits, dataset);

  if (datasetSplits.length === 0) {
    // No splits - in "mine" mode, return as-is; in "shared" mode, return empty
    if (mode === "shared") {
      return [];
    }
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

    let newValue: number;

    switch (mode) {
      case "mine":
        // Subtract only splits paid by the current user
        newValue = category.value - splitData.paidByCurrentUserTotalCents / 100;
        break;
      case "shared":
        // Only show split totals for this category
        newValue = splitData.totalCents / 100;
        break;
      case "mine-and-shared":
        // Subtract splits paid by the current user, add back user's share
        newValue =
          category.value -
          splitData.paidByCurrentUserTotalCents / 100 +
          splitData.userShareCents / 100;
        break;
      default:
        newValue = category.value;
    }

    newValue = Math.max(0, newValue);
    grandTotal += newValue;

    return {
      ...category,
      value: newValue,
    };
  });

  // For "shared" and "mine-and-shared" modes, we might have categories that only exist in splits
  // Add them if they're not already in the list
  if (mode === "shared" || mode === "mine-and-shared") {
    for (const [categoryName, splitData] of Object.entries(splitsByCategory)) {
      const existingCategory = adjustedCategories.find(
        c => c.name === categoryName
      );
      if (!existingCategory) {
        const value =
          mode === "shared"
            ? splitData.totalCents / 100
            : splitData.userShareCents / 100;
        grandTotal += value;
        adjustedCategories.push({
          name: categoryName,
          value,
          percentage: 0, // Will be recalculated
        });
      }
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
 * Adjusts monthly totals for a specific category based on split mode.
 * This function works with pre-aggregated category data and split info only.
 */
export function adjustCategoryMonthlyTotalsForSplitMode(
  baseMonthlyTotals: Array<{ date: string; total: number; label: string }>,
  splits: UserSplitInfo[],
  mode: SplitViewMode,
  dataset: SplitAggregationDataset,
  categoryName: string | null,
  periods?: MonthPeriod[]
): Array<{ date: string; total: number; label: string }> {
  if (categoryName === null) {
    return baseMonthlyTotals;
  }

  const normalizedCategoryName = categoryName;
  const splitsForCategory = splits.filter(
    split => (split.category || UNCATEGORIZED_LABEL) === normalizedCategoryName
  );

  return adjustMonthlyTotalsForSplitMode(
    baseMonthlyTotals,
    splitsForCategory,
    mode,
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
