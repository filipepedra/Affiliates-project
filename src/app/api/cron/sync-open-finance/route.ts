import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import {
  enqueueDailyOpenFinanceSync,
  markStaleSyncJobs,
  syncUnifiedTransactionsForUsers,
  type UnifiedTransactionsSyncSummary,
} from "@/lib/cron-sync";
import { SyncTelemetry } from "@/lib/telemetry/sync-errors";

// Force dynamic route generation
export const dynamic = "force-dynamic";

type CronHeartbeatStatus =
  | "started"
  | "unauthorized"
  | "misconfigured"
  | "completed"
  | "failed";

function captureCronHeartbeat(params: {
  status: CronHeartbeatStatus;
  vercelRequestId: string | null;
  userAgent: string | null;
  httpStatus?: number;
  durationMs?: number;
  usersAttempted?: number;
  usersSucceeded?: number;
  usersFailed?: number;
  unifiedUsersProcessed?: number;
}) {
  const {
    status,
    vercelRequestId,
    userAgent,
    httpStatus,
    durationMs,
    usersAttempted,
    usersSucceeded,
    usersFailed,
    unifiedUsersProcessed,
  } = params;

  const triggerSource =
    userAgent?.includes("vercel-cron") || userAgent?.includes("vercel")
      ? "vercel-cron"
      : "other";

  Sentry.captureMessage(`cron.sync-open-finance.${status}`, {
    level:
      status === "failed"
        ? "error"
        : status === "misconfigured"
          ? "fatal"
          : "info",
    tags: {
      feature: "cron-sync-open-finance",
      trigger: "cron",
      heartbeat_status: status,
      trigger_source: triggerSource,
    },
    extra: {
      vercelRequestId,
      userAgent,
      httpStatus,
      durationMs,
      usersAttempted,
      usersSucceeded,
      usersFailed,
      unifiedUsersProcessed,
    },
  });
}

export async function GET(request: Request) {
  const requestStartedAt = Date.now();
  const userAgent = request.headers.get("user-agent");
  const authHeader = request.headers.get("authorization");
  const vercelRequestId = request.headers.get("x-vercel-id");
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret) {
    console.error(
      "❌ action=enqueue trigger=cron scope=open_finance reason=missing_cron_secret"
    );
    captureCronHeartbeat({
      status: "misconfigured",
      vercelRequestId,
      userAgent,
      httpStatus: 500,
    });
    return new NextResponse("Erro de configuração do servidor", {
      status: 500,
    });
  }

  // Verify this is an authorized cron request.
  if (authHeader !== `Bearer ${cronSecret}`) {
    console.warn(
      "⚠️ action=enqueue trigger=cron scope=open_finance reason=unauthorized_request",
      {
        hasAuthorizationHeader: Boolean(authHeader),
        userAgent,
        vercelRequestId,
      }
    );
    captureCronHeartbeat({
      status: "unauthorized",
      vercelRequestId,
      userAgent,
      httpStatus: 401,
    });
    return new NextResponse("Não autorizado", { status: 401 });
  }

  console.log("🔄 action=enqueue trigger=cron scope=open_finance request", {
    userAgent,
    vercelRequestId,
  });
  captureCronHeartbeat({
    status: "started",
    vercelRequestId,
    userAgent,
  });

  // Default unified transactions summary to avoid duplication
  const defaultUnifiedTransactionsSummary: UnifiedTransactionsSyncSummary = {
    usersProcessed: 0,
    totalTransactions: 0,
    newTransactionsInserted: 0,
    categorizedCount: 0,
    categorizationQueued: 0,
    usersFailed: 0,
    errors: [],
  };

  try {
    try {
      await markStaleSyncJobs();
    } catch (error) {
      SyncTelemetry.captureStepError(
        "cron-markStaleSyncJobs",
        error,
        {
          route: "/api/cron/sync-open-finance",
          step: "markStaleSyncJobs",
        },
        "non-fatal"
      );
      console.error("⚠️ Failed to mark stale sync jobs:", error);
    }

    const summary = await enqueueDailyOpenFinanceSync();

    if (summary.status === "error") {
      captureCronHeartbeat({
        status: "failed",
        vercelRequestId,
        userAgent,
        httpStatus: 500,
        durationMs: Date.now() - requestStartedAt,
        usersAttempted: summary.results.length,
        usersSucceeded: summary.results.filter(result => result.success).length,
        usersFailed: summary.results.filter(result => !result.success).length,
      });
      return NextResponse.json(
        {
          ...summary,
          unifiedTransactions: defaultUnifiedTransactionsSummary,
        },
        { status: 500 }
      );
    }

    // If there are users with new transactions, sync unified transactions
    let unifiedTransactionsSummary: UnifiedTransactionsSyncSummary =
      defaultUnifiedTransactionsSummary;

    if (summary.usersWithNewTransactions.length > 0) {
      console.log(
        `🔄 Processing unified transactions for ${summary.usersWithNewTransactions.length} users`
      );
      unifiedTransactionsSummary = await syncUnifiedTransactionsForUsers(
        summary.usersWithNewTransactions
      );
    }

    captureCronHeartbeat({
      status: "completed",
      vercelRequestId,
      userAgent,
      httpStatus: 200,
      durationMs: Date.now() - requestStartedAt,
      usersAttempted: summary.results.length,
      usersSucceeded: summary.results.filter(result => result.success).length,
      usersFailed: summary.results.filter(result => !result.success).length,
      unifiedUsersProcessed: unifiedTransactionsSummary.usersProcessed,
    });

    return NextResponse.json({
      ...summary,
      unifiedTransactions: unifiedTransactionsSummary,
    });
  } catch (error) {
    SyncTelemetry.captureStepError(
      "cron-fatal",
      error,
      { route: "/api/cron/sync-open-finance", step: "fatal" },
      "fatal"
    );
    console.error("❌ Fatal error in cron endpoint:", error);
    captureCronHeartbeat({
      status: "failed",
      vercelRequestId,
      userAgent,
      httpStatus: 500,
      durationMs: Date.now() - requestStartedAt,
    });
    return NextResponse.json(
      {
        status: "error",
        message: "Internal server error",
        duration: "0ms",
        accounts: { total: 0, successful: 0, failed: 0 },
        creditCards: { total: 0, successful: 0, failed: 0 },
        transactions: {
          total: 0,
          creditCardsTransactions: 0,
          accountsTransactions: 0,
        },
        results: [],
        unifiedTransactions: defaultUnifiedTransactionsSummary,
      },
      { status: 500 }
    );
  }
}
