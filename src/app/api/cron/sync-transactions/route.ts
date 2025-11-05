import { NextResponse } from "next/server";
import {
  performDailyTransactionSync,
  syncUnifiedTransactionsForUsers,
} from "@/lib/cron-sync";

// Force dynamic route generation
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  // Verify this is a cron request (Vercel adds this header)
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  try {
    const summary = await performDailyTransactionSync();

    if (summary.status === "error") {
      return NextResponse.json(
        {
          ...summary,
          unifiedTransactions: {
            usersProcessed: 0,
            totalTransactions: 0,
            categorizationQueued: 0,
            usersFailed: 0,
            errors: [],
          },
        },
        { status: 500 }
      );
    }

    // If there are users with new transactions, sync unified transactions
    let unifiedTransactionsSummary = {
      usersProcessed: 0,
      totalTransactions: 0,
      categorizationQueued: 0,
      usersFailed: 0,
      errors: [] as Array<{ userId: string; error: string }>,
    };

    if (summary.usersWithNewTransactions.length > 0) {
      console.log(
        `🔄 Processing unified transactions for ${summary.usersWithNewTransactions.length} users`
      );
      unifiedTransactionsSummary =
        await syncUnifiedTransactionsForUsers(
          summary.usersWithNewTransactions
        );
    }

    return NextResponse.json({
      ...summary,
      unifiedTransactions: unifiedTransactionsSummary,
    });
  } catch (error) {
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
        unifiedTransactions: {
          usersProcessed: 0,
          totalTransactions: 0,
          categorizationQueued: 0,
          usersFailed: 0,
          errors: [],
        },
      },
      { status: 500 }
    );
  }
}
