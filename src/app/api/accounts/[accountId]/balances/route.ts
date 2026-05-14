import { NextResponse } from "next/server";
import { accountsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { serializeAccount } from "@/lib/serializers/account";
import { logOpenFinanceError } from "@/open-finance/helper";
import { resolveUserAccountAccessByClerkId } from "@/lib/user-account-access";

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

  const { accountId: accountDbId } = context.params;

  // Get user from database and verify account belongs to user
  let accountAccess;
  let dbUser;
  try {
    console.log("🔄 Getting user from database for account", accountDbId);
    const resolved = await resolveUserAccountAccessByClerkId(
      session.userId,
      accountDbId
    );
    dbUser = resolved.user;
    accountAccess = resolved.accountAccess;

    if (!dbUser) {
      return new NextResponse("Usuário não encontrado", { status: 404 });
    }

    if (!accountAccess) {
      return new NextResponse("Conta não encontrada", { status: 404 });
    }
  } catch (error) {
    console.error("Error fetching user and account:", error);
    return new NextResponse("Erro no banco de dados", { status: 500 });
  }

  // Fetch balance from API
  let balance;
  try {
    balance = await accountsApi.getBalance(
      accountAccess.consentId,
      accountAccess.account?.accountId ?? accountAccess.accountId
    );
  } catch (error) {
    logOpenFinanceError(
      `Error fetching balance for account ${accountDbId}`,
      error
    );
    return new NextResponse("Erro ao buscar saldo no Open Finance", {
      status: 500,
    });
  }

  // Update account balance in database
  let updatedAccount;
  try {
    updatedAccount = await prisma.account.update({
      where: { id: accountAccess.account?.id ?? accountDbId },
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
    });
  } catch (error) {
    console.error("Error updating account balance in database:", error);
    return new NextResponse("Erro no banco de dados", { status: 500 });
  }

  // Serialize and return account
  try {
    return NextResponse.json({
      message: "Saldo atualizado com sucesso",
      account: serializeAccount({
        ...updatedAccount,
        consentId: accountAccess.consentId,
        consent: {
          organizationName: accountAccess.consent.organizationName,
          organizationLogo: accountAccess.consent.organizationLogo,
        },
      }),
    });
  } catch (error) {
    console.error("Error serializing account:", error);
    return new NextResponse("Erro ao processar dados da conta", {
      status: 500,
    });
  }
}
