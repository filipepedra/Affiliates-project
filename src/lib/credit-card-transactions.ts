import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { serializeCreditCardTransaction } from "@/lib/serializers/credit-card-transaction";
import { CreditCardTransaction, Links } from "@/open-finance/api";
import { syncCreditCardTransactionsCore } from "@/lib/transaction-sync-core";

type UpdateCreditCardTransactionsParams = {
  accountId: string;
  getTransactionsFn: (
    consentId: string,
    accountId: string,
    searchParams?: URLSearchParams,
    next?: string
  ) => Promise<{ data: CreditCardTransaction[]; links: Links }>;
  errorMessage: string;
  successMessage: string;
  searchParams?: URLSearchParams;
  next?: string;
};

export async function updateCreditCardTransactions({
  accountId,
  getTransactionsFn,
  errorMessage,
  successMessage,
  searchParams,
  next,
}: UpdateCreditCardTransactionsParams) {
  console.log(
    `🔄 Starting credit card transaction update for account ${accountId}`
  );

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

  // Get user from database
  let dbUser;
  try {
    dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      console.log("❌ User not found in database");
      return new NextResponse("Unauthorized", { status: 401 });
    }
    console.log("✅ Found user in database:", dbUser.name);
  } catch (error) {
    console.error("❌ Error fetching user from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Verify credit card exists and belongs to user
  let creditCard;
  try {
    creditCard = await prisma.creditCard.findFirst({
      where: {
        creditCardAccountId: accountId,
        userId: dbUser.id,
      },
      include: {
        bills: {
          select: {
            billId: true,
          },
        },
      },
    });

    if (!creditCard) {
      console.log("❌ Credit card not found or doesn't belong to user");
      return new NextResponse("Unauthorized", { status: 401 });
    }
    console.log("✅ Found credit card:", accountId);
  } catch (error) {
    console.error("❌ Error fetching credit card from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Sync credit card transactions using core function
  try {
    const result = await syncCreditCardTransactionsCore({
      creditCardAccountId: creditCard.creditCardAccountId,
      consentId: creditCard.consentId,
      userId: dbUser.id,
      lastTransactionUpdate: creditCard.lastTransactionUpdate,
      billIds: creditCard.bills.map(b => b.billId),
      getTransactionsFn,
      mode: "upsert",
      categorize: true,
      searchParams,
      next,
    });

    console.log(
      `✅ Successfully synced ${result.transactionCount} credit card transactions`
    );

    // Serialize and return transactions
    const serializedTransactions = result.transactions.map(
      serializeCreditCardTransaction
    );

    return NextResponse.json({
      message: successMessage,
      updatedCount: serializedTransactions.length,
      transactions: serializedTransactions,
      failedToUpdateCount: 0,
    });
  } catch (error) {
    console.error(
      `[Open Finance Error] ❌ Error syncing credit card transactions for account ${accountId}:`,
      error
    );
    return new NextResponse(`[Open Finance Error] ${errorMessage}`, {
      status: 500,
    });
  }
}
