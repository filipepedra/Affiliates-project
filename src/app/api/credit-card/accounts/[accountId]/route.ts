import { NextResponse } from "next/server";
import { creditCardsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { serializeCreditCard } from "@/lib/serializers/credit-card";
import { logOpenFinanceError } from "@/open-finance/helper";

const syncCreditCardSchema = z.object({
  consentId: z.string(),
});

// Sync a specific credit card from the Open Finance API to the database
export async function POST(
  request: Request,
  { params }: { params: { accountId: string } }
) {
  console.log(
    "🔍 Starting POST /api/credit-card/accounts/[accountId]",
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
    const result = syncCreditCardSchema.safeParse(body);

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
      return new NextResponse("Usuário não encontrado", { status: 404 });
    }
    console.log("✅ Found user in database:", dbUser.name);
  } catch (error) {
    console.error("Error fetching user from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Fetch credit card from API
  let apiCreditCard;
  let apiCreditCardDetails;
  try {
    console.log("🔄 Fetching credit card from API...");
    // First get the basic credit card info
    const allCreditCards = await creditCardsApi.getAllCreditCards(consentId);
    apiCreditCard = allCreditCards.find(
      card => card.creditCardAccountId === accountId
    );

    if (!apiCreditCard) {
      console.log("❌ Credit card not found in API");
      return new NextResponse("Credit card not found", { status: 404 });
    }

    // Then get the detailed info
    apiCreditCardDetails = await creditCardsApi.getCreditCardById(
      consentId,
      accountId
    );
    console.log("✅ Found credit card from API");
  } catch (error) {
    logOpenFinanceError("Error fetching credit card from API", error);
    return new NextResponse("[Open Finance Error] Error fetching credit card", {
      status: 500,
    });
  }

  // Process credit card
  try {
    console.log("🔄 Starting credit card processing...");

    const data = {
      creditCardAccountId: accountId,
      brandName: apiCreditCard.brandName,
      companyCnpj: apiCreditCard.companyCnpj,
      name: apiCreditCard.name,
      productType: apiCreditCard.productType,
      productAdditionalInfo: apiCreditCard.productAdditionalInfo,
      creditCardNetwork: apiCreditCard.creditCardNetwork,
      networkAdditionalInfo: apiCreditCard.networkAdditionalInfo,
    };

    const result = await prisma.creditCard.upsert({
      where: { creditCardAccountId: accountId },
      create: {
        userId: dbUser.id,
        consentId: consentId,
        ...data,
      },
      update: {
        ...data,
        consentId: consentId,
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

    // Update payment methods
    if (apiCreditCardDetails?.paymentMethod) {
      // Upsert payment methods using the unique identificationNumber
      await Promise.all(
        apiCreditCardDetails.paymentMethod.map(method =>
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
        apiCreditCardDetails.paymentMethod.map(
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

    console.log("✅ Successfully upserted credit card:", accountId);
    const serializedCreditCard = serializeCreditCard(result);

    return NextResponse.json({
      message: "Credit card synced successfully",
      creditCard: serializedCreditCard,
    });
  } catch (error) {
    console.error("Error processing credit card:", error);
    return new NextResponse("Error processing credit card", { status: 500 });
  }
}

// Get a specific credit card from the database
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
      return new NextResponse("Usuário não encontrado", { status: 404 });
    }
  } catch (error) {
    console.error("Error fetching user from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  const { accountId } = params;

  // Fetch credit card from database
  let creditCard;
  try {
    creditCard = await prisma.creditCard.findFirst({
      where: {
        creditCardAccountId: accountId,
        userId: dbUser.id,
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

    if (!creditCard) {
      return new NextResponse("Credit card not found", { status: 404 });
    }
  } catch (error) {
    console.error("Error fetching credit card from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Serialize and return credit card
  try {
    const serializedCreditCard = serializeCreditCard(creditCard);
    return NextResponse.json(serializedCreditCard);
  } catch (error) {
    console.error("Error serializing credit card:", error);
    return new NextResponse("Error serializing credit card", { status: 500 });
  }
}
