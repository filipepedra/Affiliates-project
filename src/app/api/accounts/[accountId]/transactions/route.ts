import { NextResponse } from "next/server";
import { accountsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { serializeTransaction } from "@/lib/serializers";
import { updateTransactions } from "@/lib/transactions";
import { z } from "zod";
import { resolveUserAccountAccessByClerkId } from "@/lib/user-account-access";

// Force dynamic route generation
export const dynamic = "force-dynamic";

// Get transactions from database
export async function GET(
  request: Request,
  context: { params: { accountId: string } }
) {
  try {
    const session = await auth();
    if (!session?.userId) {
      return new NextResponse("Não autorizado", { status: 401 });
    }

    const { accountId: accountDbId } = context.params;

    // Get user from database and verify account belongs to user
    const { user: dbUser, accountAccess } =
      await resolveUserAccountAccessByClerkId(session.userId, accountDbId);

    if (!dbUser) {
      return new NextResponse("Usuário não encontrado", { status: 404 });
    }

    if (!accountAccess) {
      return new NextResponse("Conta não encontrada", { status: 404 });
    }

    // Get transactions from database
    const transactions = await prisma.transaction.findMany({
      where: { accountDbId: accountAccess.account?.id ?? accountDbId },
      orderBy: { transactionDateTime: "desc" },
    });

    // Serialize transactions
    const serializedTransactions = transactions.map(serializeTransaction);

    return NextResponse.json({
      transactions: serializedTransactions,
    });
  } catch (error) {
    console.error("Error fetching transactions:", error);
    return new NextResponse("Erro interno do servidor", { status: 500 });
  }
}

const syncTransactionsSchema = z.object({
  next: z.string().url().optional(),
});

function isValidOpenFinancePaginationUrl(next: string) {
  const baseUrl = process.env.NEXT_PUBLIC_CELCOIN_API_URL;

  if (!baseUrl) {
    return false;
  }

  const nextUrl = new URL(next);
  const expectedBaseUrl = new URL(baseUrl);
  const expectedPathPrefix = expectedBaseUrl.pathname.replace(/\/$/, "");

  return (
    nextUrl.origin === expectedBaseUrl.origin &&
    (expectedPathPrefix === "" ||
      nextUrl.pathname === expectedPathPrefix ||
      nextUrl.pathname.startsWith(`${expectedPathPrefix}/`))
  );
}

// Update transactions from Open Finance API
export async function POST(
  request: Request,
  context: { params: { accountId: string } }
) {
  const session = await auth();
  if (!session?.userId) {
    return new NextResponse("Não autorizado", { status: 401 });
  }

  const { accountId: accountDbId } = context.params;
  const { user: dbUser, accountAccess } =
    await resolveUserAccountAccessByClerkId(session.userId, accountDbId);

  if (!dbUser) {
    return new NextResponse("Usuário não encontrado", { status: 404 });
  }

  if (!accountAccess) {
    return new NextResponse("Conta não encontrada", { status: 404 });
  }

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
    return new NextResponse("Corpo da requisição inválido", { status: 400 });
  }

  const { next } = validatedData;

  if (next && !isValidOpenFinancePaginationUrl(next)) {
    return new NextResponse("URL de paginação inválida", { status: 400 });
  }

  return updateTransactions({
    accountId: accountDbId,
    getTransactionsFn: accountsApi.getAllTransactions,
    errorMessage: "Error fetching transactions",
    successMessage: "Transactions updated successfully",
    searchParams,
    next,
  });
}
