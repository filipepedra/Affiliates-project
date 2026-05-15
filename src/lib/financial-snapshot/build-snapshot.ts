import "server-only";
import * as Sentry from "@sentry/nextjs";
import { SnapshotGranularity, type Prisma } from "@prisma/client";
import { normalizeCategoryForDisplay } from "@/lib/categories/category-display";
import { prisma } from "@/lib/prisma";
import {
  getPreviousPeriodKeys,
  listRetentionPeriods,
  resolveSnapshotPeriod,
  type SnapshotPeriod,
} from "./period-utils";
import {
  FINANCIAL_SNAPSHOT_SCHEMA_VERSION,
  type BuiltFinancialSnapshot,
  type SnapshotAccountBreakdownItem,
  type SnapshotCategoryBreakdownItem,
  type SnapshotFutureInstallmentItem,
  type SnapshotIntraPeriodPatternSlot,
} from "./snapshot-types";

const SNAPSHOT_GRANULARITIES: SnapshotGranularity[] = [
  "DAY",
  "WEEK",
  "MONTH",
  "YEAR",
];

export type SnapshotTransaction = {
  id: string;
  sourceType: string;
  transactionId: string;
  transactionName?: string | null;
  brazilianAmount?: number | null;
  amount: number;
  transactionDateTime: Date;
  creditDebitType: string;
  category?: string | null;
  accountId?: string | null;
  accountDbId?: string | null;
  bankName?: string | null;
  isInstallment: boolean;
  chargeIdentificator?: number | null;
};

type AccountInstitutionLookup = Map<string, string>;

export interface BuildSnapshotInput {
  userId: string;
  granularity: SnapshotGranularity;
  periodKey: string;
  periodStart: Date;
  periodEnd: Date;
  transactions: SnapshotTransaction[];
  futureTransactions?: SnapshotTransaction[];
  accountInstitutionLookup?: AccountInstitutionLookup;
  previousTotalExpensesCents?: bigint;
  previousThreeMonthExpenseTotals?: bigint[];
  computedAt?: Date;
}

export interface BuildAndPersistSnapshotParams {
  userId: string;
  granularity: SnapshotGranularity;
  periodKey: string;
  now?: Date;
  prismaClient?: typeof prisma;
  accountInstitutionLookup?: AccountInstitutionLookup;
  preloadedFutureInstallments?: SnapshotTransaction[];
}

function toCents(
  transaction: Pick<SnapshotTransaction, "brazilianAmount" | "amount">
) {
  const value = transaction.brazilianAmount ?? transaction.amount;
  return Math.round(Math.abs(value) * 100);
}

function addCategoryAmount(
  categoryBreakdown: Map<string, SnapshotCategoryBreakdownItem>,
  category: string,
  cents: number,
  creditDebitType: string
) {
  const current =
    categoryBreakdown.get(category) ??
    ({
      category,
      totalExpensesCents: 0,
      totalIncomeCents: 0,
      transactionCount: 0,
    } satisfies SnapshotCategoryBreakdownItem);

  if (creditDebitType === "DEBITO") {
    current.totalExpensesCents += cents;
  } else if (creditDebitType === "CREDITO") {
    current.totalIncomeCents += cents;
  }
  current.transactionCount += 1;
  categoryBreakdown.set(category, current);
}

function addAccountAmount(
  accountBreakdown: Map<string, SnapshotAccountBreakdownItem>,
  transaction: SnapshotTransaction,
  cents: number,
  accountInstitutionLookup: AccountInstitutionLookup
) {
  const accountId = transaction.accountId ?? "unknown";
  const accountDbId = transaction.accountDbId ?? null;
  const sourceType = transaction.sourceType;
  const accountIdentityKey = accountDbId ?? accountId;
  const key = `${sourceType}:${accountIdentityKey}`;
  const current =
    accountBreakdown.get(key) ??
    ({
      accountId,
      accountDbId,
      institutionName:
        transaction.bankName ??
        accountInstitutionLookup.get(accountIdentityKey) ??
        accountInstitutionLookup.get(accountId) ??
        "Unknown institution",
      sourceType,
      totalExpensesCents: 0,
      totalIncomeCents: 0,
      transactionCount: 0,
    } satisfies SnapshotAccountBreakdownItem);

  if (transaction.creditDebitType === "DEBITO") {
    current.totalExpensesCents += cents;
  } else if (transaction.creditDebitType === "CREDITO") {
    current.totalIncomeCents += cents;
  }
  current.transactionCount += 1;
  accountBreakdown.set(key, current);
}

const SAO_PAULO_DAY_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
});

function getSaoPauloDayOfMonth(date: Date) {
  return Number(SAO_PAULO_DAY_FORMATTER.format(date));
}

function slotForDay(day: number): SnapshotIntraPeriodPatternSlot["slot"] {
  if (day <= 7) return "1-7";
  if (day <= 14) return "8-14";
  if (day <= 21) return "15-21";
  return "22-end";
}

function emptyIntraPeriodPattern(): SnapshotIntraPeriodPatternSlot[] {
  return ["1-7", "8-14", "15-21", "22-end"].map(slot => ({
    slot: slot as SnapshotIntraPeriodPatternSlot["slot"],
    totalExpensesCents: 0,
    totalIncomeCents: 0,
    transactionCount: 0,
  }));
}

function buildFutureInstallments(
  futureTransactions: SnapshotTransaction[]
): SnapshotFutureInstallmentItem[] {
  const seenChargeIdentificators = new Set<number>();
  const byCategory = new Map<string, SnapshotFutureInstallmentItem>();

  for (const transaction of futureTransactions) {
    if (
      !transaction.isInstallment ||
      transaction.creditDebitType !== "DEBITO"
    ) {
      continue;
    }
    if (
      transaction.chargeIdentificator !== null &&
      transaction.chargeIdentificator !== undefined
    ) {
      if (seenChargeIdentificators.has(transaction.chargeIdentificator)) {
        continue;
      }
      seenChargeIdentificators.add(transaction.chargeIdentificator);
    }

    const category = normalizeCategoryForDisplay(transaction.category);
    const current =
      byCategory.get(category) ??
      ({
        category,
        totalExpensesCents: 0,
        transactionCount: 0,
      } satisfies SnapshotFutureInstallmentItem);
    current.totalExpensesCents += toCents(transaction);
    current.transactionCount += 1;
    byCategory.set(category, current);
  }

  return Array.from(byCategory.values()).sort(
    (left, right) => right.totalExpensesCents - left.totalExpensesCents
  );
}

export function buildFinancialSnapshot(
  input: BuildSnapshotInput
): BuiltFinancialSnapshot {
  const computedAt = input.computedAt ?? new Date();
  const categoryBreakdown = new Map<string, SnapshotCategoryBreakdownItem>();
  const accountBreakdown = new Map<string, SnapshotAccountBreakdownItem>();
  const intraPeriodPattern = emptyIntraPeriodPattern();
  const accountInstitutionLookup = input.accountInstitutionLookup ?? new Map();

  let totalIncomeCents = 0;
  let totalExpensesCents = 0;
  let dataAsOf = input.periodStart;

  for (const transaction of input.transactions) {
    const cents = toCents(transaction);
    const category = normalizeCategoryForDisplay(transaction.category);
    addCategoryAmount(
      categoryBreakdown,
      category,
      cents,
      transaction.creditDebitType
    );
    addAccountAmount(
      accountBreakdown,
      transaction,
      cents,
      accountInstitutionLookup
    );

    if (transaction.creditDebitType === "DEBITO") {
      totalExpensesCents += cents;
    } else if (transaction.creditDebitType === "CREDITO") {
      totalIncomeCents += cents;
    }

    const slot = slotForDay(
      getSaoPauloDayOfMonth(transaction.transactionDateTime)
    );
    const pattern = intraPeriodPattern.find(item => item.slot === slot);
    if (pattern) {
      if (transaction.creditDebitType === "DEBITO") {
        pattern.totalExpensesCents += cents;
      } else if (transaction.creditDebitType === "CREDITO") {
        pattern.totalIncomeCents += cents;
      }
      pattern.transactionCount += 1;
    }

    if (transaction.transactionDateTime > dataAsOf) {
      dataAsOf = transaction.transactionDateTime;
    }
  }

  const previousTotalExpensesCents = input.previousTotalExpensesCents;
  const expenseDeltaCents =
    previousTotalExpensesCents === undefined
      ? undefined
      : BigInt(totalExpensesCents) - previousTotalExpensesCents;
  const expenseDeltaPercent =
    previousTotalExpensesCents === undefined ||
    previousTotalExpensesCents === 0n
      ? undefined
      : Number(expenseDeltaCents) / Number(previousTotalExpensesCents);
  const previousThreeMonthExpenseTotals =
    input.previousThreeMonthExpenseTotals ?? [];
  const threeMonthAvgCents =
    input.granularity === "MONTH" &&
    previousThreeMonthExpenseTotals.length === 3
      ? previousThreeMonthExpenseTotals.reduce(
          (sum, value) => sum + value,
          0n
        ) / 3n
      : undefined;

  return {
    userId: input.userId,
    granularity: input.granularity,
    periodKey: input.periodKey,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    totalIncomeCents: BigInt(totalIncomeCents),
    totalExpensesCents: BigInt(totalExpensesCents),
    netCashFlowCents: BigInt(totalIncomeCents - totalExpensesCents),
    transactionCount: input.transactions.length,
    previousTotalExpensesCents,
    expenseDeltaCents,
    expenseDeltaPercent,
    threeMonthAvgCents,
    categoryBreakdown: Array.from(categoryBreakdown.values()).sort(
      (left, right) => right.totalExpensesCents - left.totalExpensesCents
    ),
    accountBreakdown: Array.from(accountBreakdown.values()).sort(
      (left, right) => right.totalExpensesCents - left.totalExpensesCents
    ),
    futureInstallments:
      input.granularity === "MONTH" || input.granularity === "YEAR"
        ? buildFutureInstallments(input.futureTransactions ?? [])
        : undefined,
    intraPeriodPattern:
      input.granularity === "MONTH" || input.granularity === "YEAR"
        ? intraPeriodPattern
        : undefined,
    computedAt,
    dataAsOf,
    schemaVersion: FINANCIAL_SNAPSHOT_SCHEMA_VERSION,
  };
}

async function getAccountInstitutionLookup(
  prismaClient: typeof prisma,
  userId: string
) {
  const lookup = new Map<string, string>();
  const [accountAccesses, creditCards] = await Promise.all([
    prismaClient.userAccountAccess.findMany({
      where: { userId },
      select: {
        accountId: true,
        accountDbId: true,
        account: { select: { brandName: true } },
      },
    }),
    prismaClient.creditCard.findMany({
      where: { userId },
      select: { creditCardAccountId: true, brandName: true },
    }),
  ]);

  for (const access of accountAccesses) {
    if (access.account.brandName) {
      lookup.set(access.accountDbId, access.account.brandName);
      lookup.set(access.accountId, access.account.brandName);
    }
  }
  for (const card of creditCards) {
    if (card.brandName) {
      lookup.set(card.creditCardAccountId, card.brandName);
    }
  }

  return lookup;
}

async function getPreviousTotals(
  prismaClient: typeof prisma,
  userId: string,
  granularity: SnapshotGranularity,
  periodKey: string
) {
  const keys = getPreviousPeriodKeys(
    granularity,
    periodKey,
    granularity === "MONTH" ? 3 : 1
  );
  const rows = await prismaClient.userFinancialSnapshot.findMany({
    where: {
      userId,
      granularity,
      periodKey: { in: keys },
      schemaVersion: FINANCIAL_SNAPSHOT_SCHEMA_VERSION,
    },
    select: { periodKey: true, totalExpensesCents: true },
  });
  const byKey = new Map(
    rows.map(row => [row.periodKey, row.totalExpensesCents])
  );

  return {
    previousTotalExpensesCents: byKey.get(keys[0]),
    previousThreeMonthExpenseTotals:
      granularity === "MONTH" && keys.every(key => byKey.has(key))
        ? keys.map(key => byKey.get(key) as bigint)
        : undefined,
  };
}

function toJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

export async function buildAndPersistUserFinancialSnapshot({
  userId,
  granularity,
  periodKey,
  now = new Date(),
  prismaClient = prisma,
  accountInstitutionLookup: preloadedLookup,
  preloadedFutureInstallments,
}: BuildAndPersistSnapshotParams) {
  const period = resolveSnapshotPeriod(granularity, periodKey);
  const futureUpperBound = new Date(period.periodEnd);
  futureUpperBound.setFullYear(futureUpperBound.getFullYear() + 2);
  const [transactions, futureTransactions, accountInstitutionLookup, previous] =
    await Promise.all([
      prismaClient.unifiedTransactions.findMany({
        where: {
          userId,
          transactionDateTime: {
            gte: period.periodStart,
            lt: period.periodEnd,
          },
          isInvestment: false,
          sameHolder: false,
          isBillPayment: false,
        },
        orderBy: { transactionDateTime: "asc" },
      }),
      granularity === "MONTH" || granularity === "YEAR"
        ? preloadedFutureInstallments !== undefined
          ? Promise.resolve(
              preloadedFutureInstallments.filter(
                tx =>
                  tx.transactionDateTime >= period.periodEnd &&
                  tx.transactionDateTime < futureUpperBound
              )
            )
          : prismaClient.unifiedTransactions.findMany({
              where: {
                userId,
                transactionDateTime: {
                  gte: period.periodEnd,
                  lt: futureUpperBound,
                },
                isInstallment: true,
                isInvestment: false,
                sameHolder: false,
                isBillPayment: false,
              },
              orderBy: { transactionDateTime: "asc" },
            })
        : Promise.resolve([]),
      preloadedLookup
        ? Promise.resolve(preloadedLookup)
        : getAccountInstitutionLookup(prismaClient, userId),
      getPreviousTotals(prismaClient, userId, granularity, periodKey),
    ]);

  const snapshot = buildFinancialSnapshot({
    userId,
    granularity,
    periodKey,
    periodStart: period.periodStart,
    periodEnd: period.periodEnd,
    transactions,
    futureTransactions,
    accountInstitutionLookup,
    previousTotalExpensesCents: previous.previousTotalExpensesCents,
    previousThreeMonthExpenseTotals: previous.previousThreeMonthExpenseTotals,
    computedAt: now,
  });

  await prismaClient.userFinancialSnapshot.upsert({
    where: {
      userId_granularity_periodKey: {
        userId,
        granularity,
        periodKey,
      },
    },
    create: {
      ...snapshot,
      categoryBreakdown: toJson(snapshot.categoryBreakdown),
      accountBreakdown: toJson(snapshot.accountBreakdown),
      futureInstallments: snapshot.futureInstallments
        ? toJson(snapshot.futureInstallments)
        : undefined,
      intraPeriodPattern: snapshot.intraPeriodPattern
        ? toJson(snapshot.intraPeriodPattern)
        : undefined,
    },
    update: {
      periodStart: snapshot.periodStart,
      periodEnd: snapshot.periodEnd,
      totalIncomeCents: snapshot.totalIncomeCents,
      totalExpensesCents: snapshot.totalExpensesCents,
      netCashFlowCents: snapshot.netCashFlowCents,
      transactionCount: snapshot.transactionCount,
      previousTotalExpensesCents: snapshot.previousTotalExpensesCents ?? null,
      expenseDeltaCents: snapshot.expenseDeltaCents ?? null,
      expenseDeltaPercent: snapshot.expenseDeltaPercent ?? null,
      threeMonthAvgCents: snapshot.threeMonthAvgCents ?? null,
      categoryBreakdown: toJson(snapshot.categoryBreakdown),
      accountBreakdown: toJson(snapshot.accountBreakdown),
      futureInstallments: snapshot.futureInstallments
        ? toJson(snapshot.futureInstallments)
        : undefined,
      intraPeriodPattern: snapshot.intraPeriodPattern
        ? toJson(snapshot.intraPeriodPattern)
        : undefined,
      computedAt: snapshot.computedAt,
      dataAsOf: snapshot.dataAsOf,
      schemaVersion: snapshot.schemaVersion,
    },
  });

  return snapshot;
}

export function resolveTargetPeriods(
  targetPeriods:
    | Array<{ granularity: SnapshotGranularity; periodKey: string }>
    | undefined,
  now: Date = new Date()
): SnapshotPeriod[] {
  if (targetPeriods?.length) {
    return targetPeriods.map(target =>
      resolveSnapshotPeriod(target.granularity, target.periodKey)
    );
  }

  return SNAPSHOT_GRANULARITIES.flatMap(granularity =>
    listRetentionPeriods(granularity, now)
  );
}

export async function cleanupOldUserFinancialSnapshots({
  userId,
  now = new Date(),
  prismaClient = prisma,
}: {
  userId: string;
  now?: Date;
  prismaClient?: typeof prisma;
}) {
  let deleted = 0;
  for (const granularity of SNAPSHOT_GRANULARITIES) {
    const retainedKeys = listRetentionPeriods(granularity, now).map(
      period => period.periodKey
    );
    const result = await prismaClient.userFinancialSnapshot.deleteMany({
      where: {
        userId,
        granularity,
        periodKey: { notIn: retainedKeys },
      },
    });
    deleted += result.count;
  }
  return deleted;
}

export async function buildRetentionWindowForUser({
  userId,
  targetPeriods,
  reason,
  now = new Date(),
  prismaClient = prisma,
}: {
  userId: string;
  targetPeriods?: Array<{
    granularity: SnapshotGranularity;
    periodKey: string;
  }>;
  reason: string;
  now?: Date;
  prismaClient?: typeof prisma;
}) {
  const startedAt = Date.now();
  const periods = resolveTargetPeriods(targetPeriods, now);
  const built: BuiltFinancialSnapshot[] = [];

  const monthYearPeriods = periods.filter(
    p => p.granularity === "MONTH" || p.granularity === "YEAR"
  );
  let futureInstallmentsPromise: Promise<SnapshotTransaction[] | undefined>;
  if (monthYearPeriods.length > 0) {
    const earliestPeriodEnd = monthYearPeriods.reduce(
      (min, p) => (p.periodEnd < min ? p.periodEnd : min),
      monthYearPeriods[0].periodEnd
    );
    const latestFutureUpperBound = monthYearPeriods.reduce((max, p) => {
      const ub = new Date(p.periodEnd);
      ub.setFullYear(ub.getFullYear() + 2);
      return ub > max ? ub : max;
    }, new Date(0));
    futureInstallmentsPromise = prismaClient.unifiedTransactions
      .findMany({
        where: {
          userId,
          transactionDateTime: {
            gte: earliestPeriodEnd,
            lt: latestFutureUpperBound,
          },
          isInstallment: true,
          isInvestment: false,
          sameHolder: false,
          isBillPayment: false,
        },
        orderBy: { transactionDateTime: "asc" },
      })
      .then(rows => rows as SnapshotTransaction[]);
  } else {
    futureInstallmentsPromise = Promise.resolve(undefined);
  }

  const [accountInstitutionLookup, preloadedFutureInstallments] =
    await Promise.all([
      getAccountInstitutionLookup(prismaClient, userId),
      futureInstallmentsPromise,
    ]);

  try {
    for (const period of periods) {
      built.push(
        await buildAndPersistUserFinancialSnapshot({
          userId,
          granularity: period.granularity,
          periodKey: period.periodKey,
          now,
          prismaClient,
          accountInstitutionLookup,
          preloadedFutureInstallments,
        })
      );
    }
    const deletedRows = await cleanupOldUserFinancialSnapshots({
      userId,
      now,
      prismaClient,
    });
    const durationMs = Date.now() - startedAt;
    console.info("financial_snapshot_rebuild_completed", {
      userId,
      reason,
      periodsBuilt: built.length,
      durationMs,
      deletedRows,
    });
    return { periodsBuilt: built.length, deletedRows, durationMs };
  } catch (error) {
    Sentry.withScope(scope => {
      scope.setUser({ id: userId });
      Sentry.captureException(error, {
        tags: { domain: "financial_snapshot", stage: "builder", reason },
        extra: { periodsAttempted: periods.length, periodsBuilt: built.length },
      });
    });
    throw error;
  }
}
