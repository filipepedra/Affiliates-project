import { NextResponse } from "next/server";
import { creditCardsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { serializeCreditCardTransaction } from "@/lib/serializers/credit-card-transaction";
import { updateCreditCardTransactions } from "@/lib/credit-card-transactions";

// Force dynamic route generation
export const dynamic = "force-dynamic";

// Get current transactions for a credit card from the database
export async function GET(
  request: Request,
  { params }: { params: { accountId: string } }
) {
  // Handle authentication and authorization
  let session;
  try {
    session = await auth();
    if (!session?.userId) {
      return new NextResponse("Não autorizado", { status: 401 });
    }
  } catch (error) {
    console.error("Error authenticating user:", error);
    return new NextResponse("Erro de autenticação", { status: 401 });
  }

  // Get user from database
  let dbUser;
  try {
    dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      return new NextResponse("Não autorizado", { status: 401 });
    }
  } catch (error) {
    console.error("Error fetching user from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  const { accountId } = params;

  // Fetch current transactions from database (transactions without billId are considered current)
  let transactions;
  try {
    const creditCard = await prisma.creditCard.findUnique({
      where: {
        userId_creditCardAccountId: {
          userId: dbUser.id,
          creditCardAccountId: accountId,
        },
      },
      select: { id: true },
    });

    if (!creditCard) {
      return new NextResponse("Não autorizado", { status: 401 });
    }

    transactions = await prisma.creditCardTransaction.findMany({
      where: {
        creditCardId: creditCard.id,
        billId: null,
      },
      orderBy: { transactionDateTime: "desc" },
      include: {
        creditCard: {
          include: {
            consent: {
              select: {
                organizationLogo: true,
                organizationName: true,
              },
            },
          },
        },
      },
    });
  } catch (error) {
    console.error("Error fetching current transactions from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Serialize and return transactions
  try {
    const serializedTransactions = transactions.map(
      serializeCreditCardTransaction
    );
    return NextResponse.json(serializedTransactions);
  } catch (error) {
    console.error("Error serializing current transactions:", error);
    return new NextResponse("Error serializing current transactions", {
      status: 500,
    });
  }
}

// Update credit card current transactions from Open Finance API
export async function POST(
  request: Request,
  { params }: { params: { accountId: string } }
) {
  const { accountId } = params;

  return updateCreditCardTransactions({
    accountId,
    getTransactionsFn: creditCardsApi.getCurrentTransactions,
    errorMessage: "Error fetching current credit card transactions",
    successMessage: "Current credit card transactions updated successfully",
  });
}
