import * as Sentry from "@sentry/nextjs";
import { inngest } from "../client";
import {
  enqueueDailyOpenFinanceSync,
  markStaleSyncJobs,
  type SyncSummary,
} from "@/lib/cron-sync";
import { SyncTelemetry } from "@/lib/telemetry/sync-errors";

type InngestHeartbeatStatus = "started" | "completed" | "failed";

export interface DailyOpenFinanceSyncMetrics {
  usersAttempted: number;
  usersSucceeded: number;
  usersFailed: number;
}

export interface DailyOpenFinanceSyncResult {
  summary: SyncSummary;
  metrics: DailyOpenFinanceSyncMetrics;
  durationMs: number;
}

interface DailyOpenFinanceSyncDeps {
  markStaleSyncJobs: typeof markStaleSyncJobs;
  enqueueDailyOpenFinanceSync: typeof enqueueDailyOpenFinanceSync;
  captureMessage: typeof Sentry.captureMessage;
  now: () => number;
}

function getSummaryMetrics(summary: Pick<SyncSummary, "results">) {
  const usersAttempted = summary.results.length;
  const usersSucceeded = summary.results.filter(
    result => result.success
  ).length;

  return {
    usersAttempted,
    usersSucceeded,
    usersFailed: usersAttempted - usersSucceeded,
  };
}

function captureInngestHeartbeat(
  deps: Pick<DailyOpenFinanceSyncDeps, "captureMessage">,
  params: {
    status: InngestHeartbeatStatus;
    durationMs?: number;
    usersAttempted?: number;
    usersSucceeded?: number;
    usersFailed?: number;
    errorMessage?: string;
  }
) {
  const {
    status,
    durationMs,
    usersAttempted,
    usersSucceeded,
    usersFailed,
    errorMessage,
  } = params;

  deps.captureMessage(`inngest.sync-open-finance.${status}`, {
    level: status === "failed" ? "error" : "info",
    tags: {
      feature: "inngest-sync-open-finance",
      trigger: "cron",
      trigger_source: "inngest-cron",
      heartbeat_status: status,
    },
    extra: {
      durationMs,
      usersAttempted,
      usersSucceeded,
      usersFailed,
      errorMessage,
    },
  });
}

export async function runDailyOpenFinanceSync(
  deps: DailyOpenFinanceSyncDeps = {
    markStaleSyncJobs,
    enqueueDailyOpenFinanceSync,
    captureMessage: Sentry.captureMessage,
    now: Date.now,
  }
): Promise<DailyOpenFinanceSyncResult> {
  const startedAt = deps.now();
  let summaryForMetrics: SyncSummary | undefined;

  captureInngestHeartbeat(deps, { status: "started" });

  try {
    await deps.markStaleSyncJobs();

    const summary = await deps.enqueueDailyOpenFinanceSync();
    summaryForMetrics = summary;
    const metrics = getSummaryMetrics(summary);

    if (summary.status === "error") {
      throw new Error(summary.message ?? "Daily sync enqueue failed.");
    }

    captureInngestHeartbeat(deps, {
      status: "completed",
      durationMs: deps.now() - startedAt,
      ...metrics,
    });

    return {
      summary,
      metrics,
      durationMs: deps.now() - startedAt,
    };
  } catch (error) {
    const metrics = summaryForMetrics
      ? getSummaryMetrics(summaryForMetrics)
      : undefined;

    captureInngestHeartbeat(deps, {
      status: "failed",
      durationMs: deps.now() - startedAt,
      usersAttempted: metrics?.usersAttempted,
      usersSucceeded: metrics?.usersSucceeded,
      usersFailed: metrics?.usersFailed,
      errorMessage: error instanceof Error ? error.message : "Unknown error",
    });

    SyncTelemetry.captureStepError(
      "inngest-daily-open-finance-sync-failed",
      error,
      { functionId: "daily-open-finance-sync" },
      "fatal"
    );

    throw error;
  }
}

export const dailyOpenFinanceSync = inngest.createFunction(
  {
    id: "daily-open-finance-sync",
    name: "Daily Open Finance Sync",
    retries: 2,
  },
  { cron: "0 7 * * *" },
  async () => runDailyOpenFinanceSync()
);
