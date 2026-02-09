import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import {
  enqueueDailyOpenFinanceSync,
  markStaleSyncJobs,
  syncUnifiedTransactionsForUsers,
} from "@/lib/cron-sync";
import { prisma } from "@/lib/prisma";
import { AccessLevel, ConsentStatus } from "@prisma/client";
import { SyncTelemetry } from "@/lib/telemetry/sync-errors";
import { randomUUID } from "node:crypto";

export async function POST() {
  // Verify user is authenticated (for manual testing)
  let session;
  let dbUser;
  try {
    session = await auth();

    if (!session?.userId) {
      return new NextResponse("Não autorizado", { status: 401 });
    }

    dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      return new NextResponse("Usuário não encontrado", { status: 404 });
    }

    if (dbUser.accessLevel !== AccessLevel.ADMIN) {
      return new NextResponse("Não autorizado", { status: 401 });
    }
  } catch (error) {
    SyncTelemetry.captureStepError(
      "manual-cron-auth",
      error,
      {
        route: "/api/cron/sync-open-finance-manual",
        step: "auth",
        hasSessionUserId: Boolean(session?.userId),
      },
      "non-fatal"
    );
    console.warn("Error authenticating user:", error);
    return new NextResponse("Erro de autenticação", { status: 401 });
  }

  console.log(
    `🧪 Manual sync triggered by user: ${dbUser.id} (${dbUser.name})`
  );

  try {
    const runId = randomUUID();

    try {
      await markStaleSyncJobs();
    } catch (error) {
      SyncTelemetry.captureStepError(
        "manual-cron-markStaleSyncJobs",
        error,
        {
          route: "/api/cron/sync-open-finance-manual",
          step: "markStaleSyncJobs",
          triggeredBy: session.userId,
        },
        "non-fatal"
      );
      console.warn("⚠️ Failed to mark stale sync jobs:", error);
    }

    const summary = await enqueueDailyOpenFinanceSync();
    const jobIds = summary.results
      .map(result => result.jobId)
      .filter((jobId): jobId is string => Boolean(jobId));
    const usersTotal = summary.results.length;

    let unifiedTransactions;

    // Always call syncUnifiedTransactionsForUsers to check for old uncategorized transactions
    // Get all users with active consents (not just those with new transactions)
    if (summary.status === "completed") {
      // Get all user IDs that have active consents
      const allUsersWithConsents = await prisma.user.findMany({
        where: {
          consents: {
            some: {
              status: ConsentStatus.AUTHORISED,
            },
          },
        },
        select: {
          id: true,
        },
      });

      const allUserIds = allUsersWithConsents.map(user => user.id);

      if (allUserIds.length > 0) {
        console.log(
          `🔄 Syncing unified transactions for ${allUserIds.length} users (including checking old uncategorized transactions)...`
        );
        unifiedTransactions = await syncUnifiedTransactionsForUsers(allUserIds);
      }
    }

    if (summary.status === "error") {
      return NextResponse.json(summary, { status: 500 });
    }

    return NextResponse.json({
      ...summary,
      runId,
      jobIds,
      usersTotal,
      unifiedTransactions,
      triggeredBy: session.userId,
      type: "manual",
    });
  } catch (error) {
    SyncTelemetry.captureStepError(
      "manual-cron-fatal",
      error,
      {
        route: "/api/cron/sync-open-finance-manual",
        step: "fatal",
        triggeredBy: session.userId,
      },
      "fatal"
    );
    console.error("❌ Fatal error in manual sync endpoint:", error);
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
        runId: null,
        jobIds: [],
        usersTotal: 0,
        triggeredBy: session.userId,
        type: "manual",
      },
      { status: 500 }
    );
  }
}
