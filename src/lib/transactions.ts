import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { serializeTransaction } from "@/lib/serializers";
import { Links, Transaction } from "@/open-finance/api";
import { syncAccountTransactionsCore } from "@/lib/transaction-sync-core";

type UpdateTransactionsParams = {
  accountId: string;
  getTransactionsFn: (
    consentId: string,
    accountId: string,
    searchParams?: URLSearchParams,
    next?: string
  ) => Promise<{ data: Transaction[]; links: Links }>;
  errorMessage: string;
  successMessage: string;
  searchParams?: URLSearchParams;
  next?: string;
};

export async function updateTransactions({
  accountId,
  getTransactionsFn,
  errorMessage,
  successMessage,
  searchParams,
  next,
}: UpdateTransactionsParams) {
  console.log(`🔄 Starting transaction update for account ${accountId}`);

  // Handle authentication and authorization
  let session;
  try {
    session = await auth();
    if (!session?.userId) {
      console.log("❌ Unauthorized: No session found");
      return new NextResponse("Unauthorized", { status: 401 });
    }
    console.log("✅ Authenticated user:", session.userId);
  } catch (error) {
    console.error("❌ Error authenticating user:", error);
    return new NextResponse("Authentication error", { status: 401 });
  }

  // Get user and account from database
  let account;
  let dbUser;
  try {
    dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId, accounts: { some: { accountId } } },
      include: { accounts: true },
    });

    if (!dbUser) {
      console.log(
        `❌ User not found in database for user ${session.userId}, account ${accountId}`
      );
      return new NextResponse("User not found", { status: 404 });
    }

    account = dbUser.accounts.find(account => account.accountId === accountId)!;

    if (!account.consentId) {
      console.log("❌ Account has no associated consent");
      return new NextResponse("Account has no associated consent", {
        status: 400,
      });
    }
    console.log(
      "✅ Found account:",
      accountId,
      "with consent:",
      account.consentId
    );
  } catch (error) {
    console.error("❌ Error fetching user and account:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Sync transactions using core function
  try {
    const result = await syncAccountTransactionsCore({
      accountId,
      consentId: account.consentId,
      userId: dbUser.id,
      lastTransactionUpdate: account.lastTransactionUpdate,
      getTransactionsFn,
      mode: "upsert",
      categorize: true,
      searchParams,
      next,
    });

    console.log(
      `✅ Successfully synced ${result.transactionCount} transactions`
    );

    // Serialize and return transactions
    const serializedTransactions =
      result.transactions.map(serializeTransaction);

    return NextResponse.json({
      message: successMessage,
      transactions: serializedTransactions,
    });
  } catch (error) {
    console.error(
      `[Open Finance Error] ❌ Error syncing transactions for account ${accountId}:`,
      error
    );
    return new NextResponse(`[Open Finance Error] ${errorMessage}`, {
      status: 500,
    });
  }
}
