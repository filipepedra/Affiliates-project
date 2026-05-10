import { NextResponse } from "next/server";
import { creditCardsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import {
  serializeCreditCardLimits,
  SerializedCreditCardLimits,
} from "@/lib/serializers/credit-card-limits";
import { logOpenFinanceError } from "@/open-finance/helper";

const syncLimitsSchema = z.object({
  consentId: z.string(),
});

// Sync credit card limits from the Open Finance API to the database
export async function POST(
  request: Request,
  { params }: { params: { accountId: string } }
) {
  console.log(
    "🔍 Starting POST /api/credit-card/accounts/[accountId]/limits",
    params.accountId
  );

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
    const result = syncLimitsSchema.safeParse(body);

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
  const { accountId } = params;

  // Get user from database
  let dbUser;
  try {
    dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      console.log("❌ User not found in database");
      return new NextResponse("Não autorizado", { status: 401 });
    }
    console.log("✅ Found user in database:", dbUser.name);
  } catch (error) {
    console.error("Error fetching user from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Verify credit card exists and belongs to user
  let creditCard;
  try {
    creditCard = await prisma.creditCard.findFirst({
      where: {
        creditCardAccountId: accountId,
        userId: dbUser.id,
      },
    });

    if (!creditCard) {
      console.log("❌ Credit card not found or doesn't belong to user");
      return new NextResponse("Não autorizado", { status: 401 });
    }
  } catch (error) {
    console.error("Error fetching credit card from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Fetch limits from API
  let apiLimits;
  try {
    console.log("🔄 Fetching limits from API...");
    apiLimits = await creditCardsApi.getLimits(consentId, accountId);
    console.log(`✅ Found ${apiLimits.length} limits from API`);
  } catch (error) {
    logOpenFinanceError("Error fetching limits from API", error);
    return new NextResponse("[Open Finance Error] Error fetching limits", {
      status: 500,
    });
  }

  // Process limits
  try {
    console.log("🔄 Starting limits processing...");

    const results = await Promise.all(
      apiLimits.map(async apiLimit => {
        try {
          console.log(`📝 Processing limit: ${apiLimit.identificationNumber}`);

          const data = {
            creditLineLimitType: apiLimit.creditLineLimitType,
            consolidationType: apiLimit.consolidationType,
            identificationNumber: apiLimit.identificationNumber,
            lineName: apiLimit.lineName,
            lineNameAdditionalInfo: apiLimit.lineNameAdditionalInfo,
            isLimitFlexible: apiLimit.isLimitFlexible,
            limitAmount: parseFloat(apiLimit.limitAmount.amount),
            limitAmountCurrency: apiLimit.limitAmount.currency,
            limitAmountReason: apiLimit.limitAmount.limitAmountReason,
            usedAmount: parseFloat(apiLimit.usedAmount.amount),
            usedAmountCurrency: apiLimit.usedAmount.currency,
            availableAmount: parseFloat(apiLimit.availableAmount.amount),
            availableAmountCurrency: apiLimit.availableAmount.currency,
            customizedLimitAmount: apiLimit.customizedLimitAmount
              ? parseFloat(apiLimit.customizedLimitAmount.amount)
              : undefined,
            customizedLimitAmountCurrency:
              apiLimit.customizedLimitAmount?.currency || undefined,
          };

          const result = await prisma.creditCardLimits.upsert({
            where: {
              creditCardId_identificationNumber: {
                creditCardId: creditCard.id,
                identificationNumber: apiLimit.identificationNumber,
              },
            },
            create: {
              creditCardId: creditCard.id,
              creditCardAccountId: accountId,
              ...data,
            },
            update: data,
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

          console.log(
            `✅ Successfully upserted limit: ${apiLimit.identificationNumber}`
          );
          return serializeCreditCardLimits(result);
        } catch (error) {
          console.error(
            `❌ Error processing limit ${apiLimit.identificationNumber}:`,
            error
          );
          return null;
        }
      })
    );

    // Filter results and prepare response
    const successfulResults = results.filter(
      (result: SerializedCreditCardLimits | null) => result !== null
    ) as SerializedCreditCardLimits[];
    const failedResults = results.filter(
      (result: SerializedCreditCardLimits | null) => result === null
    );

    console.log("📊 Sync results:", {
      successful: successfulResults.length,
      failed: failedResults.length,
    });

    return NextResponse.json({
      message: "Limits synced successfully",
      updatedCount: successfulResults.length,
      limits: successfulResults,
      failedToUpdateCount: failedResults.length,
    });
  } catch (error) {
    console.error("Error processing limits:", error);
    return new NextResponse("Error processing limits", { status: 500 });
  }
}

// Get limits for a credit card from the database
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

  // Fetch limits from database
  let limits;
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

    limits = await prisma.creditCardLimits.findMany({
      where: {
        creditCardId: creditCard.id,
      },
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

    if (limits.length === 0) {
      return new NextResponse("Não autorizado", { status: 401 });
    }
  } catch (error) {
    console.error("Error fetching limits from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Serialize and return limits
  try {
    const serializedLimits = limits.map(serializeCreditCardLimits);
    return NextResponse.json(serializedLimits);
  } catch (error) {
    console.error("Error serializing limits:", error);
    return new NextResponse("Error serializing limits", { status: 500 });
  }
}
