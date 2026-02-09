import { NextResponse } from "next/server";
import {
  enqueueDailyOpenFinanceSync,
  markStaleSyncJobs,
  syncUnifiedTransactionsForUsers,
  type UnifiedTransactionsSyncSummary,
} from "@/lib/cron-sync";
import { SyncTelemetry } from "@/lib/telemetry/sync-errors";

// Force dynamic route generation
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  // Verify this is a cron request (Vercel adds this header)
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new NextResponse("Não autorizado", { status: 401 });
  }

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
