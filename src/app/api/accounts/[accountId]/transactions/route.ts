import { NextResponse } from "next/server";
import { accountsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { serializeTransaction } from "@/lib/serializers";
import { updateTransactions } from "@/lib/transactions";

// Force dynamic route generation
export const dynamic = "force-dynamic";

// Get transactions from database
export async function GET(
  request: Request,
  context: { params: { accountId: string } },
) {
  try {
    const session = await auth();
    if (!session?.userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const { accountId } = context.params;

    // Get user from database and verify account belongs to user
    const dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId, accounts: { some: { accountId } } },
      include: { accounts: true },
    });

    if (!dbUser) {
      return new NextResponse("User not found", { status: 404 });
    }

    // Get transactions from database
    const transactions = await prisma.transaction.findMany({
      where: { accountId },
      orderBy: { transactionDateTime: "desc" },
    });

    // Serialize transactions
    const serializedTransactions = transactions.map(serializeTransaction);

    return NextResponse.json({
      transactions: serializedTransactions,
    });
  } catch (error) {
    console.error("Error fetching transactions:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}

// Update transactions from Open Finance API
export async function POST(
  request: Request,
  context: { params: { accountId: string } },
) {
  const { searchParams } = new URL(request.url);

  return updateTransactions({
    accountId: context.params.accountId,
    getTransactionsFn: accountsApi.getTransactions,
    errorMessage: "Error fetching transactions",
    successMessage: "Transactions updated successfully",
    searchParams,
  });
}
