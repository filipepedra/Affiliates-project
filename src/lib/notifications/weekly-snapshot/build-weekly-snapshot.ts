import { UNCATEGORIZED_LABEL } from "@/lib/constants/category-labels";
import { normalizeCategoryForDisplay } from "@/lib/categories/category-display";
import { prisma } from "@/lib/prisma";
import type { DbUserSplit } from "@/lib/serializers/user-splits";
import { transformDbSplits } from "@/lib/serializers/user-splits";
import { getEffectiveAmountForAggregation } from "@/lib/split-view-utils";
import type { UserSplitInfo } from "@/lib/api";
import {
  getWeeklyPeriodFromWeekRef,
  shiftWeekRef,
} from "@/lib/notifications/weekly-snapshot/period";
import type { WeeklySnapshot, WeeklySnapshotPeriod } from "./snapshot-types";

const SNAPSHOT_SCHEMA_VERSION = "1";

type BuildWeeklySnapshotInput = {
  userId: string;
  period: WeeklySnapshotPeriod;
};

type SnapshotTxRow = {
  id: string;
  creditDebitType: string | null;
  amount: number;
  brazilianAmount: number | null;
  transactionDate: Date;
  category: string | null;
  sameHolder: boolean;
  isBillPayment: boolean;
  isInvestment: boolean;
};

type WeeklySnapshotFactsWindow = {
  transactions: SnapshotTxRow[];
  splitsByTransactionId: Record<string, UserSplitInfo>;
};

type WeeklySnapshotSplitInfo = UserSplitInfo;

type ComparativeMetricConfig = {
  key: string;
  label: string;
  unit: "currency_cents";
  current: number;
  previous: number;
};

type CategoryAggregate = {
  key: string;
  label: string;
  amountCents: number;
  count: number;
};

type WindowTotals = {
  incomeCents: number;
  expenseCents: number;
  uncategorizedExpenseCents: number;
  categorizedExpenses: Map<string, CategoryAggregate>;
};

type BuildWeeklySnapshotFromFactsInput = {
  userId: string;
  period: WeeklySnapshotPeriod;
  currentWeek: WeeklySnapshotFactsWindow;
  previousWeek: WeeklySnapshotFactsWindow;
  generatedAt?: Date;
};

function assertParsablePeriodDate(value: string, fieldName: string): Date {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid period.${fieldName}: ${value}`);
  }

  return date;
}

function resolveCanonicalWeeklyPeriod(
  period: WeeklySnapshotPeriod
): WeeklySnapshotPeriod {
  const canonicalPeriod = getWeeklyPeriodFromWeekRef(period.weekRef);
  const providedStartAt = assertParsablePeriodDate(period.startAt, "startAt");
  const providedEndAt = assertParsablePeriodDate(period.endAt, "endAt");
  const canonicalStartAt = assertParsablePeriodDate(
    canonicalPeriod.startAt,
    "startAt"
  );
  const canonicalEndAt = assertParsablePeriodDate(
    canonicalPeriod.endAt,
    "endAt"
  );

  if (
    providedStartAt.getTime() !== canonicalStartAt.getTime() ||
    providedEndAt.getTime() !== canonicalEndAt.getTime()
  ) {
    throw new Error(
      "Weekly snapshot period boundaries must match canonical monday_to_sunday window."
    );
  }

  if (period.weekDefinition !== canonicalPeriod.weekDefinition) {
    throw new Error(
      "Weekly snapshot period weekDefinition must be monday_to_sunday."
    );
  }

  if (period.timezone !== canonicalPeriod.timezone) {
    throw new Error(
      `Weekly snapshot period timezone must be ${canonicalPeriod.timezone}.`
    );
  }

  return {
    ...canonicalPeriod,
    ...(period.label ? { label: period.label } : {}),
  };
}

function toCurrencyCents(
  row: Pick<SnapshotTxRow, "amount" | "brazilianAmount">
): number {
  const rawAmount = row.brazilianAmount ?? row.amount;
  if (!Number.isFinite(rawAmount)) {
    throw new Error("Transaction amount is not a finite number");
  }
  return Math.round(Math.abs(rawAmount) * 100);
}

function normalizeCategory(category: string | null | undefined): string {
  const normalized = normalizeCategoryForDisplay(category?.trim());
  return normalized || UNCATEGORIZED_LABEL;
}

function toBreakdownItem(
  category: CategoryAggregate,
  totalCents: number,
  rank?: number
) {
  return {
    key: category.key,
    label: category.label,
    amount: category.amountCents,
    count: category.count,
    share: totalCents > 0 ? category.amountCents / totalCents : null,
    rank: rank ?? null,
  };
}

function buildComparativeMetric(config: ComparativeMetricConfig) {
  const delta = config.current - config.previous;
  return {
    key: config.key,
    label: config.label,
    unit: config.unit,
    value: config.current,
    previousValue: config.previous,
    delta,
    deltaPercent: config.previous === 0 ? null : delta / config.previous,
  };
}

function aggregateWindow(window: WeeklySnapshotFactsWindow): WindowTotals {
  const categorizedExpenses = new Map<string, CategoryAggregate>();
  let incomeCents = 0;
  let expenseCents = 0;
  let uncategorizedExpenseCents = 0;

  for (const tx of window.transactions) {
    if (tx.sameHolder || tx.isBillPayment || tx.isInvestment) {
      continue;
    }

    if (tx.creditDebitType === "CREDITO") {
      incomeCents += toCurrencyCents(tx);
      continue;
    }

    if (tx.creditDebitType !== "DEBITO") {
      continue;
    }

    const amountCents = toCurrencyCents(tx);
    const splitInfo = window.splitsByTransactionId[tx.id];
    const effectiveExpenseCents = getEffectiveAmountForAggregation(
      amountCents,
      splitInfo
    );

    if (!Number.isFinite(effectiveExpenseCents)) {
      throw new Error(
        `Invalid effective expense amount for transaction ${tx.id}`
      );
    }

    const normalizedExpenseCents = Math.round(Math.abs(effectiveExpenseCents));
    if (normalizedExpenseCents <= 0) {
      continue;
    }

    expenseCents += normalizedExpenseCents;

    const categoryLabel = normalizeCategory(tx.category);
    if (categoryLabel === UNCATEGORIZED_LABEL) {
      uncategorizedExpenseCents += normalizedExpenseCents;
      continue;
    }

    const existing = categorizedExpenses.get(categoryLabel);
    if (existing) {
      existing.amountCents += normalizedExpenseCents;
      existing.count += 1;
    } else {
      categorizedExpenses.set(categoryLabel, {
        key: categoryLabel,
        label: categoryLabel,
        amountCents: normalizedExpenseCents,
        count: 1,
      });
    }
  }

  return {
    incomeCents,
    expenseCents,
    uncategorizedExpenseCents,
    categorizedExpenses,
  };
}

function sortCategoriesDesc(
  categories: Iterable<CategoryAggregate>
): CategoryAggregate[] {
  return Array.from(categories).sort((a, b) => {
    if (b.amountCents !== a.amountCents) {
      return b.amountCents - a.amountCents;
    }
    if (b.count !== a.count) {
      return b.count - a.count;
    }
    return a.label.localeCompare(b.label);
  });
}

function isTransactionWithinPeriod(
  tx: Pick<SnapshotTxRow, "transactionDate">,
  periodStart: Date,
  periodEnd: Date
): boolean {
  const time = tx.transactionDate.getTime();
  return time >= periodStart.getTime() && time <= periodEnd.getTime();
}

function buildFactsWindow(
  allTransactions: SnapshotTxRow[],
  splitsByTransactionId: Record<string, WeeklySnapshotSplitInfo>,
  period: WeeklySnapshotPeriod
): WeeklySnapshotFactsWindow {
  const start = assertParsablePeriodDate(period.startAt, "startAt");
  const end = assertParsablePeriodDate(period.endAt, "endAt");

  const transactions = allTransactions.filter(tx =>
    isTransactionWithinPeriod(tx, start, end)
  );

  const transactionIdsInWindow = new Set(transactions.map(tx => tx.id));
  const windowSplitsByTransactionId = Object.fromEntries(
    Object.entries(splitsByTransactionId).filter(([txId]) =>
      transactionIdsInWindow.has(txId)
    )
  );

  return {
    transactions,
    splitsByTransactionId: windowSplitsByTransactionId,
  };
}

export async function buildWeeklySnapshot({
  userId,
  period,
}: BuildWeeklySnapshotInput): Promise<WeeklySnapshot> {
  const canonicalPeriod = resolveCanonicalWeeklyPeriod(period);
  const currentPeriodEnd = assertParsablePeriodDate(
    canonicalPeriod.endAt,
    "endAt"
  );
  const previousPeriod = getWeeklyPeriodFromWeekRef(
    shiftWeekRef(canonicalPeriod.weekRef, -1)
  );
  const previousPeriodStart = assertParsablePeriodDate(
    previousPeriod.startAt,
    "startAt"
  );

  const [transactions, splitRows] = await Promise.all([
    prisma.unifiedTransactions.findMany({
      where: {
        userId,
        transactionDate: {
          gte: previousPeriodStart,
          lte: currentPeriodEnd,
        },
      },
      select: {
        id: true,
        creditDebitType: true,
        amount: true,
        brazilianAmount: true,
        transactionDate: true,
        category: true,
        sameHolder: true,
        isBillPayment: true,
        isInvestment: true,
      },
    }),
    prisma.transactionSplit.findMany({
      where: {
        voidedAt: null,
        participants: {
          some: {
            userId,
          },
        },
        // Both checks are intentional: participants.some ensures the user was
        // part of this specific split; group.members.some ensures the user is
        // still an active member of the group (excludes stale/left groups).
        group: {
          deletedAt: null,
          members: {
            some: {
              userId,
              status: "ACTIVE",
            },
          },
        },
        unifiedTransaction: {
          transactionDate: {
            gte: previousPeriodStart,
            lte: currentPeriodEnd,
          },
        },
      },
      include: {
        group: {
          select: {
            id: true,
            name: true,
            icon: true,
          },
        },
        participants: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
        },
        unifiedTransaction: {
          select: {
            id: true,
            userId: true,
            // transactionName and transactionDateTime are required by transformDbSplits
            // but not consumed by the snapshot output
            transactionName: true,
            amount: true,
            brazilianAmount: true,
            transactionDateTime: true,
            transactionDate: true,
            creditDebitType: true,
            category: true,
          },
        },
      },
    }),
  ]);

  const transformedSplits = transformDbSplits(splitRows as DbUserSplit[], {
    userId,
    logPrefix: "[buildWeeklySnapshot]",
  });

  const splitsByTransactionId: Record<string, UserSplitInfo> =
    Object.fromEntries(
      transformedSplits.map(split => [
        split.unifiedTransactionId,
        // TODO: Align transformDbSplits output with UserSplitInfo. The
        // transformer still carries Date fields while UserSplitInfo expects
        // serialized strings, so this cast is temporary.
        split as unknown as UserSplitInfo,
      ])
    );

  const currentWeek = buildFactsWindow(
    transactions,
    splitsByTransactionId,
    canonicalPeriod
  );
  const previousWeek = buildFactsWindow(
    transactions,
    splitsByTransactionId,
    previousPeriod
  );

  return buildWeeklySnapshotFromFacts({
    userId,
    period: canonicalPeriod,
    currentWeek,
    previousWeek,
  });
}

export function buildWeeklySnapshotFromFacts({
  userId,
  period,
  currentWeek,
  previousWeek,
  generatedAt = new Date(),
}: BuildWeeklySnapshotFromFactsInput): WeeklySnapshot {
  if (Number.isNaN(generatedAt.getTime())) {
    throw new Error("generatedAt must be a valid Date");
  }

  const current = aggregateWindow(currentWeek);
  const previous = aggregateWindow(previousWeek);

  const currentNetCashflow = current.incomeCents - current.expenseCents;
  const previousNetCashflow = previous.incomeCents - previous.expenseCents;

  const currentCategorizedSorted = sortCategoriesDesc(
    current.categorizedExpenses.values()
  );
  const previousCategorizedSorted = sortCategoriesDesc(
    previous.categorizedExpenses.values()
  );
  const currentCategorizedTotal = currentCategorizedSorted.reduce(
    (sum, item) => sum + item.amountCents,
    0
  );
  const previousCategorizedTotal = previousCategorizedSorted.reduce(
    (sum, item) => sum + item.amountCents,
    0
  );

  const noIncomeNotes =
    current.incomeCents === 0 ? ["No income transactions in period"] : [];

  const expenseNotes: string[] = [];
  if (current.expenseCents === 0) {
    expenseNotes.push("No expense transactions in period");
  }
  if (
    current.expenseCents > 0 &&
    currentCategorizedSorted.length === 0 &&
    current.uncategorizedExpenseCents > 0
  ) {
    expenseNotes.push("All expense transactions are uncategorized");
  }

  return {
    userId,
    period,
    generatedAt: generatedAt.toISOString(),
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    income: {
      status: "available",
      summaryMetrics: [
        buildComparativeMetric({
          key: "total_income",
          label: "Total income",
          unit: "currency_cents",
          current: current.incomeCents,
          previous: previous.incomeCents,
        }),
      ],
      ...(noIncomeNotes.length > 0 ? { notes: noIncomeNotes } : {}),
    },
    expenses: {
      status: "available",
      summaryMetrics: [
        buildComparativeMetric({
          key: "total_expenses",
          label: "Total expenses",
          unit: "currency_cents",
          current: current.expenseCents,
          previous: previous.expenseCents,
        }),
        buildComparativeMetric({
          key: "net_cashflow",
          label: "Net cashflow",
          unit: "currency_cents",
          current: currentNetCashflow,
          previous: previousNetCashflow,
        }),
        buildComparativeMetric({
          key: "uncategorized_expenses",
          label: "Uncategorized expenses",
          unit: "currency_cents",
          current: current.uncategorizedExpenseCents,
          previous: previous.uncategorizedExpenseCents,
        }),
      ],
      breakdowns: [
        {
          key: "expense_categories_top3",
          label: "Top 3 expense categories",
          items: currentCategorizedSorted
            .slice(0, 3)
            .map((item, index) =>
              toBreakdownItem(item, currentCategorizedTotal, index + 1)
            ),
        },
        {
          key: "largest_expense_category",
          label: "Largest expense category",
          items:
            currentCategorizedSorted.length > 0
              ? [
                  toBreakdownItem(
                    currentCategorizedSorted[0],
                    currentCategorizedTotal,
                    1
                  ),
                ]
              : [],
        },
        {
          key: "expense_categories_all",
          label: "All expense categories (current week)",
          items: currentCategorizedSorted.map((item, index) =>
            toBreakdownItem(item, currentCategorizedTotal, index + 1)
          ),
        },
        {
          key: "expense_categories_all_previous_week",
          label: "All expense categories (previous week)",
          items: previousCategorizedSorted.map((item, index) =>
            toBreakdownItem(item, previousCategorizedTotal, index + 1)
          ),
        },
      ],
      ...(expenseNotes.length > 0 ? { notes: expenseNotes } : {}),
    },
  };
}

export type {
  BuildWeeklySnapshotInput,
  BuildWeeklySnapshotFromFactsInput,
  WeeklySnapshotSplitInfo,
};
