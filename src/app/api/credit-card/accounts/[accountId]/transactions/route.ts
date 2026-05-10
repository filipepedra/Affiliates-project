import { NextResponse } from "next/server";
import { creditCardsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { serializeCreditCardTransaction } from "@/lib/serializers/credit-card-transaction";
import { updateCreditCardTransactions } from "@/lib/credit-card-transactions";
import { z } from "zod";

// Force dynamic route generation
export const dynamic = "force-dynamic";

// Get all transactions for a credit card from the database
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

  // Fetch transactions from database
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
    console.error("Error fetching transactions from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Serialize and return transactions
  try {
    const serializedTransactions = transactions.map(
      serializeCreditCardTransaction
    );
    return NextResponse.json(serializedTransactions);
  } catch (error) {
    console.error("Error serializing transactions:", error);
    return new NextResponse("Error serializing transactions", { status: 500 });
  }
}

const syncTransactionsSchema = z.object({
  next: z.string().optional(),
});

// Update credit card transactions from Open Finance API
export async function POST(
  request: Request,
  { params }: { params: { accountId: string } }
) {
  const { accountId } = params;

  // Extract search parameters from request URL
  const { searchParams } = new URL(request.url);

  // Validate request body
  let validatedData;
  try {
    const body = await request.json();
    const result = syncTransactionsSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        {
          message: "Invalid request body",
          errors: result.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    validatedData = result.data;
  } catch (error) {
    console.error("Error validating request body:", error);
    return new NextResponse("Invalid request body", { status: 400 });
  }

  const { next } = validatedData;

  return updateCreditCardTransactions({
    accountId,
    getTransactionsFn: creditCardsApi.getAllTransactions,
    errorMessage: "Error fetching credit card transactions",
    successMessage: "Credit card transactions updated successfully",
    searchParams,
    next,
  });
}
