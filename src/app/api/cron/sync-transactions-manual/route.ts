import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import {
  performDailyTransactionSync,
  syncUnifiedTransactionsForUsers,
} from "@/lib/cron-sync";
import { prisma } from "@/lib/prisma";
import { AccessLevel } from "@prisma/client";

export async function POST() {
  // Verify user is authenticated (for manual testing)
  let session;
  let dbUser;
  try {
    session = await auth();

    if (!session?.userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      return new NextResponse("User not found", { status: 404 });
    }

    if (dbUser.accessLevel !== AccessLevel.ADMIN) {
      return new NextResponse("Unauthorized", { status: 401 });
    }
  } catch (error) {
    console.error("Error authenticating user:", error);
    return new NextResponse("Authentication error", { status: 401 });
  }

  console.log(
    `🧪 Manual sync triggered by user: ${dbUser.id} (${dbUser.name})`
  );

  try {
    const summary = await performDailyTransactionSync();

    let unifiedTransactions;

    if (
      summary.status === "completed" &&
      summary.usersWithNewTransactions.length > 0
    ) {
      try {
        unifiedTransactions = await syncUnifiedTransactionsForUsers(
          summary.usersWithNewTransactions
        );
      } catch (error) {
        console.error(
          "❌ Error syncing unified transactions after Open Finance sync:",
          error
        );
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
