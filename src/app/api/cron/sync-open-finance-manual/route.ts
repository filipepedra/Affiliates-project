import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";
import {
  enqueueDailyOpenFinanceSync,
  markStaleSyncJobs,
  syncUnifiedTransactionsForUsers,
} from "@/lib/cron-sync";
import { prisma } from "@/lib/prisma";
import { AccessLevel, ConsentStatus } from "@prisma/client";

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
    Sentry.captureException(error, {
      level: "warning",
      tags: {
        domain: "sync",
        stage: "manual-cron-auth",
        severity: "non-fatal",
      },
      extra: {
        route: "/api/cron/sync-open-finance-manual",
        step: "auth",
        hasSessionUserId: Boolean(session?.userId),
      },
    });
    console.warn("Error authenticating user:", error);
    return new NextResponse("Erro de autenticação", { status: 401 });
  }

  console.log(
    `🧪 Manual sync triggered by user: ${dbUser.id} (${dbUser.name})`
  );

  try {
    try {
      await markStaleSyncJobs();
    } catch (error) {
      Sentry.captureException(error, {
        level: "warning",
        tags: {
          domain: "sync",
          stage: "manual-cron-markStaleSyncJobs",
          severity: "non-fatal",
        },
        extra: {
          route: "/api/cron/sync-open-finance-manual",
          step: "markStaleSyncJobs",
          triggeredBy: session.userId,
        },
      });
      console.warn("⚠️ Failed to mark stale sync jobs:", error);
    }

    const summary = await enqueueDailyOpenFinanceSync();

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
      unifiedTransactions,
      triggeredBy: session.userId,
      type: "manual",
    });
  } catch (error) {
    Sentry.captureException(error, {
      level: "error",
      tags: {
        domain: "sync",
        stage: "manual-cron-fatal",
        severity: "fatal",
      },
      extra: {
        route: "/api/cron/sync-open-finance-manual",
        step: "fatal",
        triggeredBy: session.userId,
      },
    });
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
        triggeredBy: session.userId,
        type: "manual",
      },
      { status: 500 }
    );
  }
}
