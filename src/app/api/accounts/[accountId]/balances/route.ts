import { NextResponse } from "next/server";
import { accountsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { serializeAccount } from "@/lib/serializers/account";
import { logOpenFinanceError } from "@/open-finance/helper";

// Force dynamic route generation
export const dynamic = "force-dynamic";

// Update account balance from Open Finance API
export async function POST(
  request: Request,
  context: { params: { accountId: string } }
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

  const { accountId } = context.params;

  // Get user from database and verify account belongs to user
  let account;
  try {
    console.log("🔄 Getting user from database for account", accountId);
    const dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId, accounts: { some: { accountId } } },
      include: { accounts: true },
    });

    if (!dbUser) {
      return new NextResponse("Usuário não encontrado", { status: 404 });
    }

    account = dbUser.accounts.find(account => account.accountId === accountId)!;

    if (!account.consentId) {
      return new NextResponse("Account has no associated consent", {
        status: 400,
      });
    }
  } catch (error) {
    console.error("Error fetching user and account:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Fetch balance from API
  let balance;
  try {
    balance = await accountsApi.getBalance(account.consentId, accountId);
  } catch (error) {
    logOpenFinanceError(
      `Error fetching balance for account ${accountId}`,
      error
    );
    return new NextResponse("[Open Finance Error] Error fetching balance", {
      status: 500,
    });
  }

  // Update account balance in database
  let updatedAccount;
  try {
    updatedAccount = await prisma.account.update({
      where: { accountId },
      data: {
        availableAmount: parseFloat(balance?.availableAmount?.amount || "0"),
        availableAmountCurrency: balance?.availableAmount?.currency,
        blockedAmount: parseFloat(balance?.blockedAmount?.amount || "0"),
        blockedAmountCurrency: balance?.blockedAmount?.currency,
        automaticallyInvestedAmount: parseFloat(
          balance?.automaticallyInvestedAmount?.amount || "0"
        ),
        automaticallyInvestedAmountCurrency:
          balance?.automaticallyInvestedAmount?.currency,
        balanceUpdateDateTime: balance?.updateDateTime,
      },
      include: {
        consent: {
          select: {
            organizationLogo: true,
            organizationName: true,
          },
        },
      },
    });
  } catch (error) {
    console.error("Error updating account balance in database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Serialize and return account
  try {
    return NextResponse.json({
      message: "Balance updated successfully",
      account: serializeAccount(updatedAccount),
    });
  } catch (error) {
    console.error("Error serializing account:", error);
    return new NextResponse("Error processing account data", { status: 500 });
  }
}
