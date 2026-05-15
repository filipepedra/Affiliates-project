import { SnapshotGranularity } from "@prisma/client";

export const FINANCIAL_SNAPSHOT_SCHEMA_VERSION = "2";

export interface SnapshotCategoryBreakdownItem {
  category: string;
  totalExpensesCents: number;
  totalIncomeCents: number;
  transactionCount: number;
}

export interface SnapshotAccountBreakdownItem {
  accountId: string;
  accountDbId?: string | null;
  institutionName: string;
  sourceType: string;
  totalExpensesCents: number;
  totalIncomeCents: number;
  transactionCount: number;
}

export interface SnapshotFutureInstallmentItem {
  category: string;
  totalExpensesCents: number;
  transactionCount: number;
}

export interface SnapshotIntraPeriodPatternSlot {
  slot: "1-7" | "8-14" | "15-21" | "22-end";
  totalExpensesCents: number;
  totalIncomeCents: number;
  transactionCount: number;
}

export interface BuiltFinancialSnapshot {
  userId: string;
  granularity: SnapshotGranularity;
  periodKey: string;
  periodStart: Date;
  periodEnd: Date;
  totalIncomeCents: bigint;
  totalExpensesCents: bigint;
  netCashFlowCents: bigint;
  transactionCount: number;
  previousTotalExpensesCents?: bigint;
  expenseDeltaCents?: bigint;
  expenseDeltaPercent?: number;
  threeMonthAvgCents?: bigint;
  categoryBreakdown: SnapshotCategoryBreakdownItem[];
  accountBreakdown: SnapshotAccountBreakdownItem[];
  futureInstallments?: SnapshotFutureInstallmentItem[];
  intraPeriodPattern?: SnapshotIntraPeriodPatternSlot[];
  computedAt: Date;
  dataAsOf: Date;
  schemaVersion: string;
}

export interface FinancialSnapshotSummary {
  userId: string;
  granularity: SnapshotGranularity;
  periodKey: string;
  totalIncomeCents: number;
  totalExpensesCents: number;
  netCashFlowCents: number;
  transactionCount: number;
  topCategories: SnapshotCategoryBreakdownItem[];
  topAccounts: SnapshotAccountBreakdownItem[];
  schemaVersion: string;
}

export type SnapshotRebuildReason =
  | "user_created"
  | "sync_completed"
  | "daily_cron"
  | "manual_backfill";

export interface SnapshotTargetPeriod {
  granularity: SnapshotGranularity;
  periodKey: string;
}
