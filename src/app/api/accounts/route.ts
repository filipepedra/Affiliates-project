import { NextResponse } from "next/server";
import { accountsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { serializeAccount } from "@/lib/serializers/account";
import { logOpenFinanceError } from "@/open-finance/helper";
import { getAvailableResourceIdsForConsent } from "@/lib/open-finance/resources-inventory";
import { ConsentStatus, ResourceType } from "@prisma/client";

const syncAccountsSchema = z.object({
  consentId: z.string(),
});

// Sync accounts from the Open Finance API to the database
export async function POST(request: Request) {
  console.log("🔍 Starting POST /api/accounts");

  // Handle authentication and authorization
  let session;
  try {
    session = await auth();
    if (!session?.userId) {
      console.log("❌ Unauthorized: No session found");
      return new NextResponse("Não autorizado", { status: 401 });
    }
    console.log("✅ Authenticated user:", session.userId);
  } catch (error) {
    console.error("Error authenticating user:", error);
    return new NextResponse("Erro de autenticação", { status: 401 });
  }

  // Validate request body
  let validatedData;
  try {
    const body = await request.json();
    console.log("📦 Request body:", body);
    const result = syncAccountsSchema.safeParse(body);

    if (!result.success) {
      console.log("❌ Validation error:", result.error.flatten().fieldErrors);
      return NextResponse.json(
        {
          message: "Corpo da requisição inválido",
          errors: result.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    validatedData = result.data;
    console.log("✅ Valid consentId:", validatedData.consentId);
  } catch (error) {
    console.error("Error validating request body:", error);
    return new NextResponse("Corpo da requisição inválido", { status: 400 });
  }

  const { consentId } = validatedData;

  // Get user from database
  let dbUser;
  try {
    dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      console.log("❌ User not found in database");
      return new NextResponse("Usuário não encontrado", { status: 404 });
    }
    console.log("✅ Found user in database:", dbUser.name);
  } catch (error) {
    console.error("Error fetching user from database:", error);
    return new NextResponse("Erro no banco de dados", { status: 500 });
  }

  try {
    const consent = await prisma.consent.findUnique({
      where: { consentId, userId: dbUser.id },
    });

    if (!consent) {
      console.log("❌ Consent not found for authenticated user");
      return new NextResponse("Consentimento não encontrado", { status: 404 });
    }
  } catch (error) {
    console.error("Error fetching consent from database:", error);
    return new NextResponse("Erro no banco de dados", { status: 500 });
  }

  let accountResourceIds: string[] = [];
  try {
    const { resourceIds, hadRefreshFailures } =
      await getAvailableResourceIdsForConsent({
        consentId,
        resourceType: ResourceType.ACCOUNT,
      });
    accountResourceIds = resourceIds;
    if (hadRefreshFailures && accountResourceIds.length === 0) {
      return NextResponse.json(
        {
          message:
            "Não foi possível atualizar os recursos do Open Finance no momento. Tente novamente em instantes.",
        },
        { status: 503 }
      );
    }
  } catch (error) {
    logOpenFinanceError("Error fetching account resources", error);
    return new NextResponse("Erro ao buscar contas no Open Finance", {
      status: 500,
    });
  }

  // Process each account
  let results;
  try {
    console.log("🔄 Starting account processing...");
    results = await Promise.all(
      accountResourceIds.map(async accountId => {
        try {
          console.log(`📝 Processing account: ${accountId}`);
          // Get detailed account information and balance concurrently
          const [accountDetails, balance] = await Promise.all([
            accountsApi.getAccountById(consentId, accountId).catch(error => {
              logOpenFinanceError(
                `❌ Error fetching account details for ID: ${accountId}`,
                error
              );
              return null;
            }),
            accountsApi.getBalance(consentId, accountId).catch(error => {
              logOpenFinanceError(
                `❌ Error fetching balance for ID: ${accountId}`,
                error
              );
              return null;
            }),
          ]);

          if (
            !accountDetails?.type ||
            !accountDetails.compeCode ||
            !accountDetails.number ||
            !accountDetails.checkDigit ||
            !accountDetails.branchCode
          ) {
            throw new Error(
              `Incomplete account details for resource ${accountId}`
            );
          }

          console.log(`✅ Fetched details for account ${accountId}:`, {
            hasDetails: !!accountDetails,
            hasBalance: !!balance,
          });

          const data = {
            accountId,
            brandName: null,
            companyCnpj: null,
            type: accountDetails.type,
            compeCode: accountDetails.compeCode,
            number: accountDetails.number,
            checkDigit: accountDetails.checkDigit,
            branchCode: accountDetails.branchCode,
            // From AccountDetails
            subtype: accountDetails?.subtype ?? null,
            currency: accountDetails?.currency ?? "BRL",
            // From AccountBalance
            availableAmount: parseFloat(
              balance?.availableAmount?.amount ?? "0"
            ),
            availableAmountCurrency:
              balance?.availableAmount?.currency ?? "BRL",
            blockedAmount: parseFloat(balance?.blockedAmount?.amount ?? "0"),
            blockedAmountCurrency: balance?.blockedAmount?.currency ?? "BRL",
            automaticallyInvestedAmount: parseFloat(
              balance?.automaticallyInvestedAmount?.amount ?? "0"
            ),
            automaticallyInvestedAmountCurrency:
              balance?.automaticallyInvestedAmount?.currency ?? "BRL",
            balanceUpdateDateTime: balance?.updateDateTime,
          };

          const result = await prisma.account.upsert({
            where: { accountId },
            create: {
              userId: dbUser.id,
              consentId,
              ...data,
            },
            update: {
              consentId,
              type: data.type,
              compeCode: data.compeCode,
              number: data.number,
              checkDigit: data.checkDigit,
              branchCode: data.branchCode,
              subtype: data.subtype,
              currency: data.currency,
              availableAmount: data.availableAmount,
              availableAmountCurrency: data.availableAmountCurrency,
              blockedAmount: data.blockedAmount,
              blockedAmountCurrency: data.blockedAmountCurrency,
              automaticallyInvestedAmount: data.automaticallyInvestedAmount,
              automaticallyInvestedAmountCurrency:
                data.automaticallyInvestedAmountCurrency,
              balanceUpdateDateTime: data.balanceUpdateDateTime,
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
          console.log(`✅ Successfully upserted account: ${accountId}`);
          return serializeAccount(result);
        } catch (error) {
          console.error(`❌ Error processing account ${accountId}:`, error);
          return null;
        }
      })
    );
  } catch (error) {
    console.error("Error processing accounts:", error);
    return new NextResponse("Erro ao processar contas", { status: 500 });
  }

  // Filter results and prepare response
  try {
    const successfulResults = results.filter(result => result !== null);
    const failedResults = results.filter(result => result === null);

    console.log("📊 Sync results:", {
      successful: successfulResults.length,
      failed: failedResults.length,
    });

    return NextResponse.json({
      message: "Accounts synced successfully",
      updatedCount: successfulResults.length,
      accounts: successfulResults,
      failedToUpdateCount: failedResults.length,
    });
  } catch (error) {
    console.error("Error preparing response:", error);
    return new NextResponse("Erro ao preparar resposta", { status: 500 });
  }
}

// Get all accounts from the database
export async function GET() {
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
      return new NextResponse("Usuário não encontrado", { status: 404 });
    }
  } catch (error) {
    console.error("Error fetching user from database:", error);
    return new NextResponse("Erro no banco de dados", { status: 500 });
  }

  // Fetch accounts from database
  let accounts;
  try {
    accounts = await prisma.account.findMany({
      where: {
        userId: dbUser.id,
        consent: { status: ConsentStatus.AUTHORISED },
      },
      orderBy: { availableAmount: "desc" },
      include: {
        // TODO: think about this (adding all transactions may impact performance)
        // transactions: {
        //   orderBy: {
        //     createdAt: "desc",
        //   },
        //   // Including all transactions - note this may impact performance
        //   // for accounts with many transactions
        // },
        consent: {
          select: {
            organizationLogo: true,
            organizationName: true,
          },
        },
      },
    });
  } catch (error) {
    console.error("Error fetching accounts from database:", error);
    return new NextResponse("Erro no banco de dados", { status: 500 });
  }

  // Serialize and return accounts
  try {
    return NextResponse.json(accounts.map(serializeAccount));
  } catch (error) {
    console.error("Error serializing accounts:", error);
    return new NextResponse("Erro ao processar contas", { status: 500 });
  }
}
