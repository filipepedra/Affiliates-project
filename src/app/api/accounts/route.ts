import { NextResponse } from "next/server";
import { accountsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { serializeAccount } from "@/lib/serializers/account";
import { computeAccountTotalBalance } from "@/lib/bank-helper";
import { logOpenFinanceError } from "@/open-finance/helper";
import { getAvailableResourceIdsForConsent } from "@/open-finance/resources-inventory";
import { ConsentStatus, ResourceType } from "@prisma/client";
import { upsertUserAccountAccessByRecency } from "@/lib/user-account-access";
import { requireUser } from "@/lib/auth-helpers";
import { SyncTelemetry } from "@/lib/telemetry/sync-errors";
import {
  assertCompleteAccountDetails,
  buildAccountDetailsSyncData,
} from "@/open-finance/resource-sync-helpers";

const syncAccountsSchema = z.object({
  consentId: z.string(),
});

// Sync accounts from the Open Finance API to the database
export async function POST(request: Request) {
  console.log("Starting account sync request");

  // Handle authentication and authorization
  const authResult = await requireUser({
    request,
    routeGroup: "accounts",
  });
  if ("error" in authResult) {
    return authResult.error;
  }
  const dbUser = authResult.user;

  // Validate request body
  let validatedData;
  try {
    const body = await request.json();
    const result = syncAccountsSchema.safeParse(body);

    if (!result.success) {
      console.log("Invalid account sync request body", {
        fields: Object.keys(result.error.flatten().fieldErrors),
      });
      return NextResponse.json(
        {
          message: "Corpo da requisição inválido",
          errors: result.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    validatedData = result.data;
    console.log("Valid account sync request");
  } catch (error) {
    console.error("Error validating request body:", error);
    return new NextResponse("Corpo da requisição inválido", { status: 400 });
  }

  const { consentId } = validatedData;

  let consentRecord;
  try {
    consentRecord = await prisma.consent.findUnique({
      where: { consentId, userId: dbUser.id },
      select: {
        consentId: true,
        status: true,
        statusUpdateDateTime: true,
        organizationName: true,
        organizationLogo: true,
        brandId: true,
      },
    });

    if (!consentRecord) {
      console.log("Consent not found for authenticated user");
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
    console.log("Starting account resource processing", {
      accountResourceCount: accountResourceIds.length,
    });
    results = await Promise.all(
      accountResourceIds.map(async accountId => {
        try {
          if (!consentRecord.brandId) {
            SyncTelemetry.captureStepError(
              "POST /api/accounts.missingBrandId",
              new Error("Missing brandId for account sync consent"),
              { userId: dbUser.id, consentId },
              "warning"
            );
            return null;
          }
          // Get detailed account information and balance concurrently
          const [accountDetails, balance] = await Promise.all([
            accountsApi.getAccountById(consentId, accountId).catch(error => {
              logOpenFinanceError(
                "Error fetching account details during account sync",
                error
              );
              return null;
            }),
            accountsApi.getBalance(consentId, accountId).catch(error => {
              logOpenFinanceError(
                "Error fetching account balance during account sync",
                error
              );
              return null;
            }),
          ]);

          assertCompleteAccountDetails(accountDetails, accountId);
          const accountDetailsData =
            buildAccountDetailsSyncData(accountDetails);

          console.log("Fetched account details and balance", {
            hasDetails: !!accountDetails,
            hasBalance: !!balance,
          });

          const data = {
            accountId,
            brandId: consentRecord.brandId,
            brandName: null,
            companyCnpj: null,
            ...accountDetailsData,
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
            detailsSyncedAt: new Date(),
          };

          const result = await prisma.account.upsert({
            where: {
              brandId_accountId: {
                brandId: consentRecord.brandId,
                accountId,
              },
            },
            create: {
              ...data,
            },
            update: {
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
              detailsSyncedAt: data.detailsSyncedAt,
            },
          });

          const accountAccess = await upsertUserAccountAccessByRecency({
            userId: dbUser.id,
            accountId,
            accountDbId: result.id,
            consentId,
            consentStatus: consentRecord.status,
            consentStatusUpdatedAt: consentRecord.statusUpdateDateTime,
            stage: "POST /api/accounts",
          });

          console.log("Successfully upserted account resource");
          return serializeAccount({
            ...result,
            consentId: accountAccess.consentId,
            consent: {
              organizationName: accountAccess.consent.organizationName,
              organizationLogo: accountAccess.consent.organizationLogo,
            },
          });
        } catch (error) {
          console.error("Error processing account resource:", error);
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

    console.log("Account sync results", {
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
export async function GET(request: Request) {
  const authResult = await requireUser({
    request,
    routeGroup: "accounts",
  });
  if ("error" in authResult) {
    return authResult.error;
  }
  const dbUser = authResult.user;

  // Fetch accounts from database
  let accounts;
  try {
    const accountAccesses = await prisma.userAccountAccess.findMany({
      where: {
        userId: dbUser.id,
        consent: { status: ConsentStatus.AUTHORISED },
      },
      include: {
        account: true,
        consent: {
          select: {
            organizationLogo: true,
            organizationName: true,
          },
        },
      },
    });

    accounts = accountAccesses
      .map(access => ({
        ...access.account,
        consentId: access.consentId,
        consent: {
          organizationName: access.consent.organizationName,
          organizationLogo: access.consent.organizationLogo,
        },
      }))
      .sort(
        (a, b) => computeAccountTotalBalance(b) - computeAccountTotalBalance(a)
      );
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
