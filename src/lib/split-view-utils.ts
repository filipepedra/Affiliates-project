import type { UserSplitInfo } from "./api";

export type SplitViewMode = "mine" | "shared" | "mine-and-shared";

export const SPLIT_VIEW_MODE_LABELS: Record<SplitViewMode, string> = {
  mine: "Meus",
  shared: "Compartilhados",
  "mine-and-shared": "Ambos",
};

export const DEFAULT_SPLIT_VIEW_MODE: SplitViewMode = "mine";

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

/**
 * Transforms an array of monthly totals based on split view mode.
 */
export function transformMonthlyTotals(
  monthlyTotals: Array<{ month: string; total: number; label: string }>,
  splitsByTransactionId: Record<string, UserSplitInfo>,
  transactionsByMonth: Record<string, Array<{ id: string; amount: number }>>,
  mode: SplitViewMode
): Array<{ month: string; total: number; label: string }> {
  if (mode === "mine" && Object.keys(splitsByTransactionId).length === 0) {
    // No splits exist, return original totals
    return monthlyTotals;
  }

  return monthlyTotals.map(monthData => {
    const monthTransactions = transactionsByMonth[monthData.month] || [];
    let newTotal = 0;

    for (const tx of monthTransactions) {
      const splitInfo = splitsByTransactionId[tx.id];
      const amountCents = Math.round(tx.amount * 100);
      newTotal += getEffectiveAmountForAggregation(
        amountCents,
        splitInfo,
        mode
      );
    }

    return {
      ...monthData,
      total: newTotal / 100, // Convert back to decimal for display
    };
  });
}

/**
 * Transforms category totals based on split view mode.
 */
export function transformCategoryTotals(
  categories: Array<{ name: string; value: number; percentage: number }>,
  splitsByTransactionId: Record<string, UserSplitInfo>,
  transactionsByCategory: Record<string, Array<{ id: string; amount: number }>>,
  mode: SplitViewMode
): Array<{ name: string; value: number; percentage: number }> {
  if (mode === "mine" && Object.keys(splitsByTransactionId).length === 0) {
    // No splits exist, return original categories
    return categories;
  }

  let grandTotal = 0;
  const transformedCategories = categories.map(category => {
    const categoryTransactions = transactionsByCategory[category.name] || [];
    let newValue = 0;

    for (const tx of categoryTransactions) {
      const splitInfo = splitsByTransactionId[tx.id];
      const amountCents = Math.round(tx.amount * 100);
      newValue += getEffectiveAmountForAggregation(
        amountCents,
        splitInfo,
        mode
      );
    }

    const valueInDecimal = newValue / 100;
    grandTotal += valueInDecimal;

    return {
      ...category,
      value: valueInDecimal,
    };
  });

  // Recalculate percentages
  return transformedCategories
    .map(category => ({
      ...category,
      percentage: grandTotal > 0 ? (category.value / grandTotal) * 100 : 0,
    }))
    .filter(category => category.value > 0);
}

// ============================================================================
// Functions for transforming pre-aggregated data using splits info only
// ============================================================================

/**
 * Groups splits by month (using transactionDate).
 * Returns aggregated split data per month.
 */
function groupSplitsByMonth(
  splits: UserSplitInfo[]
): Record<string, { totalCents: number; userShareCents: number }> {
  const result: Record<string, { totalCents: number; userShareCents: number }> =
    {};

  for (const split of splits) {
    // Extract month from transactionDate (format: "YYYY-MM-DD" or ISO string)
    const date = new Date(split.transactionDate || split.transactionDateTime);
    const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

    if (!result[monthKey]) {
      result[monthKey] = { totalCents: 0, userShareCents: 0 };
    }
    result[monthKey].totalCents += split.totalAmountCents;
    result[monthKey].userShareCents += split.userShareAmountCents;
  }

  return result;
}

/**
 * Groups splits by category.
 * Returns aggregated split data per category.
 */
function groupSplitsByCategory(
  splits: UserSplitInfo[]
): Record<string, { totalCents: number; userShareCents: number }> {
  const result: Record<string, { totalCents: number; userShareCents: number }> =
    {};

  for (const split of splits) {
    const category = split.category || "Outros";

    if (!result[category]) {
      result[category] = { totalCents: 0, userShareCents: 0 };
    }
    result[category].totalCents += split.totalAmountCents;
    result[category].userShareCents += split.userShareAmountCents;
  }

  return result;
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
  mode: SplitViewMode
): Array<{ date: string; total: number; label: string }> {
  if (splits.length === 0) {
    // No splits - in "mine" mode, return as-is; in "shared" mode, return zeros
    if (mode === "shared") {
      return monthlyTotals.map(m => ({ ...m, total: 0 }));
    }
    return monthlyTotals;
  }

  const splitsByMonth = groupSplitsByMonth(splits);

  return monthlyTotals.map(monthData => {
    // Extract YYYY-MM from the date string
    const date = new Date(monthData.date);
    const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const splitData = splitsByMonth[monthKey] || {
      totalCents: 0,
      userShareCents: 0,
    };

    let newTotal: number;

    switch (mode) {
      case "mine":
        // Subtract all split amounts (they should be hidden)
        newTotal = monthData.total - splitData.totalCents / 100;
        break;
      case "shared":
        // Only show split totals
        newTotal = splitData.totalCents / 100;
        break;
      case "mine-and-shared":
        // Subtract full split amounts, add back user's share
        newTotal =
          monthData.total -
          splitData.totalCents / 100 +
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
  mode: SplitViewMode
): Array<{ name: string; value: number; percentage: number }> {
  if (splits.length === 0) {
    // No splits - in "mine" mode, return as-is; in "shared" mode, return empty
    if (mode === "shared") {
      return [];
    }
    return categories;
  }

  const splitsByCategory = groupSplitsByCategory(splits);

  let grandTotal = 0;

  // First pass: calculate new values
  const adjustedCategories = categories.map(category => {
    const splitData = splitsByCategory[category.name] || {
      totalCents: 0,
      userShareCents: 0,
    };

    let newValue: number;

    switch (mode) {
      case "mine":
        // Subtract split amounts from this category
        newValue = category.value - splitData.totalCents / 100;
        break;
      case "shared":
        // Only show split totals for this category
        newValue = splitData.totalCents / 100;
        break;
      case "mine-and-shared":
        // Subtract full split amounts, add back user's share
        newValue =
          category.value -
          splitData.totalCents / 100 +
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

  // For "shared" mode, we might have categories that only exist in splits
  // Add them if they're not already in the list
  if (mode === "shared") {
    for (const [categoryName, splitData] of Object.entries(splitsByCategory)) {
      const existingCategory = adjustedCategories.find(
        c => c.name === categoryName
      );
      if (!existingCategory) {
        const value = splitData.totalCents / 100;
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
 * Filters splits to only include those within a specific month period.
 */
export function filterSplitsForMonth(
  splits: UserSplitInfo[],
  periodStart: Date,
  periodEnd: Date
): UserSplitInfo[] {
  return splits.filter(split => {
    const splitDate = new Date(
      split.transactionDate || split.transactionDateTime
    );
    return splitDate >= periodStart && splitDate <= periodEnd;
  });
}
