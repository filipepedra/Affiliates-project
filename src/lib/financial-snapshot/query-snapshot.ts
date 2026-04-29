import "server-only";
import { SnapshotGranularity } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { normalizeCategoryForDisplay } from "@/lib/categories/category-display";
import {
  FINANCIAL_SNAPSHOT_SCHEMA_VERSION,
  type FinancialSnapshotSummary,
  type SnapshotAccountBreakdownItem,
  type SnapshotCategoryBreakdownItem,
} from "./snapshot-types";

function toNumber(value: bigint | number | null | undefined) {
  if (value === null || value === undefined) return 0;
  return typeof value === "bigint" ? Number(value) : value;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export async function getUserFinancialSnapshot({
  userId,
  granularity,
  periodKey,
  prismaClient = prisma,
}: {
  userId: string;
  granularity: SnapshotGranularity;
  periodKey: string;
  prismaClient?: typeof prisma;
}) {
  return prismaClient.userFinancialSnapshot.findUnique({
    where: {
      userId_granularity_periodKey: {
        userId,
        granularity,
        periodKey,
      },
    },
  });
}

export async function listUserFinancialSnapshotsInRange({
  userId,
  granularity,
  periodStart,
  periodEnd,
  prismaClient = prisma,
}: {
  userId: string;
  granularity: SnapshotGranularity;
  periodStart: Date;
  periodEnd: Date;
  prismaClient?: typeof prisma;
}) {
  return prismaClient.userFinancialSnapshot.findMany({
    where: {
      userId,
      granularity,
      periodStart: { gte: periodStart },
      periodEnd: { lte: periodEnd },
      schemaVersion: FINANCIAL_SNAPSHOT_SCHEMA_VERSION,
    },
    orderBy: { periodStart: "asc" },
  });
}

export async function getCategoryMovingAverageCents({
  userId,
  category,
  months,
  prismaClient = prisma,
}: {
  userId: string;
  category: string;
  months: number;
  prismaClient?: typeof prisma;
}) {
  const normalizedCategory = normalizeCategoryForDisplay(category);
  const rows = await prismaClient.userFinancialSnapshot.findMany({
    where: {
      userId,
      granularity: "MONTH",
      schemaVersion: FINANCIAL_SNAPSHOT_SCHEMA_VERSION,
    },
    select: { categoryBreakdown: true },
    orderBy: { periodStart: "desc" },
    take: months,
  });
  if (rows.length === 0) return undefined;

  const total = rows.reduce((sum, row) => {
    const breakdown = asArray<SnapshotCategoryBreakdownItem>(
      row.categoryBreakdown
    );
    const item = breakdown.find(entry => entry.category === normalizedCategory);
    return sum + (item?.totalExpensesCents ?? 0);
  }, 0);

  return Math.round(total / rows.length);
}

export async function getAgentFinancialSnapshotSummary({
  userId,
  granularity,
  periodKey,
  prismaClient = prisma,
}: {
  userId: string;
  granularity: SnapshotGranularity;
  periodKey: string;
  prismaClient?: typeof prisma;
}): Promise<FinancialSnapshotSummary | null> {
  const snapshot = await getUserFinancialSnapshot({
    userId,
    granularity,
    periodKey,
    prismaClient,
  });
  if (!snapshot) return null;

  const topCategories = asArray<SnapshotCategoryBreakdownItem>(
    snapshot.categoryBreakdown
  )
    .slice()
    .sort((left, right) => right.totalExpensesCents - left.totalExpensesCents)
    .slice(0, 5);
  const topAccounts = asArray<SnapshotAccountBreakdownItem>(
    snapshot.accountBreakdown
  )
    .slice()
    .sort((left, right) => right.totalExpensesCents - left.totalExpensesCents)
    .slice(0, 5);

  return {
    userId: snapshot.userId,
    granularity: snapshot.granularity,
    periodKey: snapshot.periodKey,
    totalIncomeCents: toNumber(snapshot.totalIncomeCents),
    totalExpensesCents: toNumber(snapshot.totalExpensesCents),
    netCashFlowCents: toNumber(snapshot.netCashFlowCents),
    transactionCount: snapshot.transactionCount,
    topCategories,
    topAccounts,
    schemaVersion: snapshot.schemaVersion,
  };
}
