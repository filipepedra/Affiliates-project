import { NextResponse } from "next/server";
import { creditCardsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { serializeCreditCard } from "@/lib/serializers/credit-card";
import { logOpenFinanceError } from "@/open-finance/helper";
import { getAvailableResourceIdsForConsent } from "@/lib/open-finance/resources-inventory";
import { ResourceType } from "@prisma/client";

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

  let apiCreditCardDetails;
  try {
    const { resourceIds, hadRefreshFailures } =
      await getAvailableResourceIdsForConsent({
        consentId,
        resourceType: ResourceType.CREDIT_CARD_ACCOUNT,
      });
    const isAvailableResource = resourceIds.includes(accountId);
    if (hadRefreshFailures && !isAvailableResource) {
      return NextResponse.json(
        {
          message:
            "Não foi possível atualizar os recursos de cartões no Open Finance no momento. Tente novamente em instantes.",
        },
        { status: 503 }
      );
    }
    if (!isAvailableResource) {
      console.log("❌ Credit card not found in resource inventory");
      return new NextResponse("Cartão de crédito não encontrado", {
        status: 404,
      });
    }

    apiCreditCardDetails = await creditCardsApi.getCreditCardById(
      consentId,
      accountId
    );
    if (
      !apiCreditCardDetails?.name ||
      !apiCreditCardDetails.productType ||
      !apiCreditCardDetails.creditCardNetwork
    ) {
      throw new Error(
        `Incomplete credit card details for resource ${accountId}`
      );
    }

    console.log("✅ Found credit card from API");
  } catch (error) {
    logOpenFinanceError("Error fetching credit card from API", error);
    return new NextResponse(
      "Erro ao buscar cartão de crédito no Open Finance",
      {
        status: 500,
      }
    );
  }

  // Process credit card
  try {
    console.log("🔄 Starting credit card processing...");

    const data = {
      creditCardAccountId: accountId,
      brandName: null,
      companyCnpj: null,
      name: apiCreditCardDetails.name,
      productType: apiCreditCardDetails.productType,
      productAdditionalInfo: apiCreditCardDetails.productAdditionalInfo ?? null,
      creditCardNetwork: apiCreditCardDetails.creditCardNetwork,
      networkAdditionalInfo: apiCreditCardDetails.networkAdditionalInfo ?? null,
    };

    const result = await prisma.creditCard.upsert({
      where: { creditCardAccountId: accountId },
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

    const paymentMethods = apiCreditCardDetails.paymentMethod ?? [];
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
          notIn: paymentMethods.map(method => method.identificationNumber),
        },
      },
    });

    console.log("✅ Successfully upserted credit card:", accountId);
    const serializedCreditCard = serializeCreditCard(result);

    return NextResponse.json({
      message: "Credit card synced successfully",
      creditCard: serializedCreditCard,
    });
  } catch (error) {
    console.error("Error processing credit card:", error);
    return new NextResponse("Erro ao processar cartão de crédito", {
      status: 500,
    });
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
    return new NextResponse("Erro no banco de dados", { status: 500 });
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
      return new NextResponse("Cartão de crédito não encontrado", {
        status: 404,
      });
    }
  } catch (error) {
    console.error("Error fetching credit card from database:", error);
    return new NextResponse("Erro no banco de dados", { status: 500 });
  }

  // Serialize and return credit card
  try {
    const serializedCreditCard = serializeCreditCard(creditCard);
    return NextResponse.json(serializedCreditCard);
  } catch (error) {
    console.error("Error serializing credit card:", error);
    return new NextResponse("Erro ao serializar cartão de crédito", {
      status: 500,
    });
  }
}
