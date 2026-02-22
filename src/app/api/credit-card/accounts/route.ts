import { NextResponse } from "next/server";
import { creditCardsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import {
  serializeCreditCard,
  SerializedCreditCard,
} from "@/lib/serializers/credit-card";
import { getSerializedCreditCardsForUser } from "@/lib/credit-cards";
import { logOpenFinanceError } from "@/open-finance/helper";
import { getAvailableResourceIdsForConsent } from "@/lib/open-finance/resources-inventory";
import { ResourceType } from "@prisma/client";

const syncCreditCardsSchema = z.object({
  consentId: z.string(),
});

// Sync credit cards from the Open Finance API to the database
export async function POST(request: Request) {
  console.log("🔍 Starting POST /api/credit-card/accounts");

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
    const result = syncCreditCardsSchema.safeParse(body);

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

  let creditCardResourceIds: string[] = [];
  try {
    const { resourceIds, hadRefreshFailures } =
      await getAvailableResourceIdsForConsent({
        consentId,
        resourceType: ResourceType.CREDIT_CARD_ACCOUNT,
      });
    creditCardResourceIds = resourceIds;
    if (hadRefreshFailures && creditCardResourceIds.length === 0) {
      return NextResponse.json(
        {
          message:
            "Não foi possível atualizar os recursos de cartões no Open Finance no momento. Tente novamente em instantes.",
        },
        { status: 503 }
      );
    }
  } catch (error) {
    logOpenFinanceError("Error fetching credit card resources", error);
    return new NextResponse(
      "Erro ao buscar cartões de crédito no Open Finance",
      {
        status: 500,
      }
    );
  }

  // Process each credit card
  let results;
  try {
    console.log("🔄 Starting credit card processing...");
    results = await Promise.all(
      creditCardResourceIds.map(async creditCardAccountId => {
        try {
          console.log(`📝 Processing credit card: ${creditCardAccountId}`);

          // Get detailed credit card information
          const creditCardDetails = await creditCardsApi
            .getCreditCardById(consentId, creditCardAccountId)
            .catch(error => {
              logOpenFinanceError(
                `❌ Error fetching credit card details for ID: ${creditCardAccountId}`,
                error
              );
              return null;
            });

          if (
            !creditCardDetails?.name ||
            !creditCardDetails.productType ||
            !creditCardDetails.creditCardNetwork
          ) {
            throw new Error(
              `Incomplete credit card details for resource ${creditCardAccountId}`
            );
          }

          console.log(
            `✅ Fetched details for credit card ${creditCardAccountId}:`,
            {
              hasDetails: !!creditCardDetails,
            }
          );

          const data = {
            creditCardAccountId,
            brandName: null,
            companyCnpj: null,
            name: creditCardDetails.name,
            productType: creditCardDetails.productType,
            productAdditionalInfo:
              creditCardDetails.productAdditionalInfo ?? null,
            creditCardNetwork: creditCardDetails.creditCardNetwork,
            networkAdditionalInfo:
              creditCardDetails.networkAdditionalInfo ?? null,
          };

          const result = await prisma.creditCard.upsert({
            where: { creditCardAccountId },
            create: {
              userId: dbUser.id,
              consentId,
              ...data,
            },
            update: {
              consentId,
              name: data.name,
              productType: data.productType,
              productAdditionalInfo: data.productAdditionalInfo,
              creditCardNetwork: data.creditCardNetwork,
              networkAdditionalInfo: data.networkAdditionalInfo,
            },
            include: {
              consent: {
                select: {
                  organizationLogo: true,
                  organizationName: true,
                },
              },
              paymentMethod: true,
              bills: true,
              limits: true,
            },
          });

          // If we have details, update payment methods
          const paymentMethods = creditCardDetails.paymentMethod ?? [];
          await Promise.all(
            paymentMethods.map(method =>
              prisma.paymentMethod.upsert({
                where: { identificationNumber: method.identificationNumber },
                create: {
                  identificationNumber: method.identificationNumber,
                  isMultipleCreditCard: method.isMultipleCreditCard,
                  creditCardId: result.creditCardAccountId,
                },
                update: {
                  isMultipleCreditCard: method.isMultipleCreditCard,
                  creditCardId: result.creditCardAccountId,
                },
              })
            )
          );

          await prisma.paymentMethod.deleteMany({
            where: {
              creditCardId: result.creditCardAccountId,
              identificationNumber: {
                notIn: paymentMethods.map(
                  method => method.identificationNumber
                ),
              },
            },
          });

          console.log(
            `✅ Successfully upserted credit card: ${creditCardAccountId}`
          );
          return serializeCreditCard(result);
        } catch (error) {
          console.error(
            `❌ Error processing credit card ${creditCardAccountId}:`,
            error
          );
          return null;
        }
      })
    );
  } catch (error) {
    console.error("Error processing credit cards:", error);
    return new NextResponse("Erro ao processar cartões de crédito", {
      status: 500,
    });
  }

  // Filter results and prepare response
  try {
    const successfulResults = results.filter(
      (result: SerializedCreditCard | null) => result !== null
    ) as SerializedCreditCard[];
    const failedResults = results.filter(
      (result: SerializedCreditCard | null) => result === null
    );

    console.log("📊 Sync results:", {
      successful: successfulResults.length,
      failed: failedResults.length,
    });

    return NextResponse.json({
      message: "Credit cards synced successfully",
      updatedCount: successfulResults.length,
      creditCards: successfulResults,
      failedToUpdateCount: failedResults.length,
    });
  } catch (error) {
    console.error("Error preparing response:", error);
    return new NextResponse("Erro ao preparar resposta", { status: 500 });
  }
}

// Get all credit cards from the database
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

  try {
    const creditCards = await getSerializedCreditCardsForUser(dbUser.id);
    return NextResponse.json(creditCards);
  } catch (error) {
    console.error("Error fetching credit cards from database:", error);
    return new NextResponse("Erro no banco de dados", { status: 500 });
  }
}
