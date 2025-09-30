import { NextResponse } from "next/server";
import { creditCardsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import {
  serializeCreditCard,
  SerializedCreditCard,
} from "@/lib/serializers/credit-card";
import { logOpenFinanceError } from "@/open-finance/helper";
import { ConsentStatus } from "@prisma/client";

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
      return new NextResponse("Unauthorized", { status: 401 });
    }
    console.log("✅ Authenticated user:", session.userId);
  } catch (error) {
    console.error("Error authenticating user:", error);
    return new NextResponse("Authentication error", { status: 401 });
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
          message: "Invalid request body",
          errors: result.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    validatedData = result.data;
    console.log("✅ Valid consentId:", validatedData.consentId);
  } catch (error) {
    console.error("Error validating request body:", error);
    return new NextResponse("Invalid request body", { status: 400 });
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
      return new NextResponse("User not found", { status: 404 });
    }
    console.log("✅ Found user in database:", dbUser.name);
  } catch (error) {
    console.error("Error fetching user from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Fetch credit cards from API
  let apiCreditCards;
  try {
    console.log("🔄 Fetching credit cards from API...");
    apiCreditCards = await creditCardsApi.getAllCreditCards(consentId);
    console.log(`✅ Found ${apiCreditCards.length} credit cards from API`);
  } catch (error) {
    logOpenFinanceError("Error fetching credit cards from API", error);
    return new NextResponse(
      "[Open Finance Error] Error fetching credit cards",
      { status: 500 }
    );
  }

  // Process each credit card
  let results;
  try {
    console.log("🔄 Starting credit card processing...");
    results = await Promise.all(
      apiCreditCards.map(async apiCreditCard => {
        try {
          console.log(
            `📝 Processing credit card: ${apiCreditCard.creditCardAccountId}`
          );

          // Get detailed credit card information
          const creditCardDetails = await creditCardsApi
            .getCreditCardById(consentId, apiCreditCard.creditCardAccountId)
            .catch(error => {
              logOpenFinanceError(
                `❌ Error fetching credit card details for ID: ${apiCreditCard.creditCardAccountId}`,
                error
              );
              return null;
            });

          console.log(
            `✅ Fetched details for credit card ${apiCreditCard.creditCardAccountId}:`,
            {
              hasDetails: !!creditCardDetails,
            }
          );

          const data = {
            creditCardAccountId: apiCreditCard.creditCardAccountId,
            brandName: apiCreditCard.brandName,
            companyCnpj: apiCreditCard.companyCnpj,
            name: apiCreditCard.name,
            productType: apiCreditCard.productType,
            productAdditionalInfo: apiCreditCard.productAdditionalInfo,
            creditCardNetwork: apiCreditCard.creditCardNetwork,
            networkAdditionalInfo: apiCreditCard.networkAdditionalInfo,
          };

          const result = await prisma.creditCard.upsert({
            where: { creditCardAccountId: apiCreditCard.creditCardAccountId },
            create: {
              userId: dbUser.id,
              consentId: consentId,
              ...data,
            },
            update: data,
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
          if (creditCardDetails?.paymentMethod) {
            // Upsert payment methods using the unique identificationNumber
            await Promise.all(
              creditCardDetails.paymentMethod.map(method =>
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

            // Remove payment methods that are no longer in the API response
            const apiIdentificationNumbers = new Set(
              creditCardDetails.paymentMethod.map(
                method => method.identificationNumber
              )
            );

            await prisma.paymentMethod.deleteMany({
              where: {
                creditCardId: result.creditCardAccountId,
                identificationNumber: {
                  notIn: Array.from(apiIdentificationNumbers),
                },
              },
            });
          }

          console.log(
            `✅ Successfully upserted credit card: ${apiCreditCard.creditCardAccountId}`
          );
          return serializeCreditCard(result);
        } catch (error) {
          console.error(
            `❌ Error processing credit card ${apiCreditCard.creditCardAccountId}:`,
            error
          );
          return null;
        }
      })
    );
  } catch (error) {
    console.error("Error processing credit cards:", error);
    return new NextResponse("Error processing credit cards", { status: 500 });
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
    return new NextResponse("Error preparing response", { status: 500 });
  }
}

// Get all credit cards from the database
export async function GET() {
  // Handle authentication and authorization
  let session;
  try {
    session = await auth();
    if (!session?.userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }
  } catch (error) {
    console.error("Error authenticating user:", error);
    return new NextResponse("Authentication error", { status: 401 });
  }

  // Get user from database
  let dbUser;
  try {
    dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      return new NextResponse("User not found", { status: 404 });
    }
  } catch (error) {
    console.error("Error fetching user from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Fetch credit cards from database
  let creditCards;
  try {
    creditCards = await prisma.creditCard.findMany({
      where: {
        userId: dbUser.id,
        consent: { status: ConsentStatus.AUTHORISED },
      },
      orderBy: { createdAt: "desc" },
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
  } catch (error) {
    console.error("Error fetching credit cards from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Serialize and return credit cards
  try {
    const serializedCreditCards = creditCards.map(serializeCreditCard);
    return NextResponse.json(serializedCreditCards);
  } catch (error) {
    console.error("Error serializing credit cards:", error);
    return new NextResponse("Error serializing credit cards", { status: 500 });
  }
}
