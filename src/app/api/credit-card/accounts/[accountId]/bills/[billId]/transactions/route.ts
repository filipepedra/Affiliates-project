import { NextResponse } from "next/server";
import { creditCardsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { CreditCardTransactionCreditDebitType } from "@prisma/client";
import {
  serializeCreditCardTransaction,
  SerializedCreditCardTransaction,
} from "@/lib/serializers/credit-card-transaction";

const syncBillTransactionsSchema = z.object({
  consentId: z.string(),
});

// Sync credit card bill transactions from the Open Finance API to the database
export async function POST(
  request: Request,
  { params }: { params: { accountId: string; billId: string } },
) {
  console.log(
    "🔍 Starting POST /api/credit-card/accounts/[accountId]/bills/[billId]/transactions",
    params.accountId,
    params.billId,
  );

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
    const result = syncBillTransactionsSchema.safeParse(body);

    if (!result.success) {
      console.log("❌ Validation error:", result.error.flatten().fieldErrors);
      return NextResponse.json(
        {
          message: "Invalid request body",
          errors: result.error.flatten().fieldErrors,
        },
        { status: 400 },
      );
    }

    validatedData = result.data;
    console.log("✅ Valid consentId:", validatedData.consentId);
  } catch (error) {
    console.error("Error validating request body:", error);
    return new NextResponse("Invalid request body", { status: 400 });
  }

  const { consentId } = validatedData;
  const { accountId, billId } = params;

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

  // Verify credit card and bill exist and belong to user
  let creditCard;
  let bill;
  try {
    creditCard = await prisma.creditCard.findFirst({
      where: {
        creditCardAccountId: accountId,
        userId: dbUser.id,
      },
    });

    if (!creditCard) {
      console.log("❌ Credit card not found or doesn't belong to user");
      return new NextResponse("Credit card not found", { status: 404 });
    }

    bill = await prisma.creditCardBill.findFirst({
      where: {
        billId: billId,
        creditCard: {
          creditCardAccountId: accountId,
          userId: dbUser.id,
        },
      },
    });

    if (!bill) {
      console.log("❌ Bill not found or doesn't belong to user");
      return new NextResponse("Bill not found", { status: 404 });
    }
  } catch (error) {
    console.error("Error fetching credit card or bill from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Fetch bill transactions from API
  let apiTransactions;
  try {
    console.log("🔄 Fetching bill transactions from API...");
    apiTransactions = await creditCardsApi.getBillTransactions(
      consentId,
      accountId,
      billId,
    );
    console.log(
      `✅ Found ${apiTransactions.length} bill transactions from API`,
    );
  } catch (error) {
    console.error("Error fetching bill transactions from API:", error);
    return new NextResponse("Error fetching bill transactions", {
      status: 500,
    });
  }

  // Process each transaction
  let results;
  try {
    console.log("🔄 Starting bill transaction processing...");
    results = await Promise.all(
      apiTransactions.map(async (apiTransaction) => {
        try {
          console.log(
            `📝 Processing bill transaction: ${apiTransaction.transactionId}`,
          );

          const data = {
            transactionId: apiTransaction.transactionId,
            identificationNumber: apiTransaction.identificationNumber,
            transactionName: apiTransaction.transactionName,
            billId: apiTransaction.billId,
            creditDebitType:
              apiTransaction.creditDebitType as CreditCardTransactionCreditDebitType,
            transactionType: apiTransaction.transactionType,
            transactionalAdditionalInfo:
              apiTransaction.transactionalAdditionalInfo,
            paymentType: apiTransaction.paymentType,
            feeType: apiTransaction.feeType,
            feeTypeAdditionalInfo: apiTransaction.feeTypeAdditionalInfo,
            otherCreditsType: apiTransaction.otherCreditsType,
            otherCreditsAdditionalInfo:
              apiTransaction.otherCreditsAdditionalInfo,
            chargeIdentificator: apiTransaction.chargeIdentificator,
            chargeNumber: apiTransaction.chargeNumber,
            brazilianAmount: parseFloat(apiTransaction.brazilianAmount.amount),
            brazilianAmountCurrency: apiTransaction.brazilianAmount.currency,
            amount: parseFloat(apiTransaction.amount.amount),
            amountCurrency: apiTransaction.amount.currency,
            transactionDateTime: new Date(apiTransaction.transactionDateTime),
            billPostDate: new Date(apiTransaction.billPostDate),
            payeeMCC: apiTransaction.payeeMCC,
          };

          const result = await prisma.creditCardTransaction.upsert({
            where: { transactionId: apiTransaction.transactionId },
            create: {
              creditCardAccountId: creditCard.creditCardAccountId,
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
            `✅ Successfully upserted bill transaction: ${apiTransaction.transactionId}`,
          );
          return serializeCreditCardTransaction(result);
        } catch (error) {
          console.error(
            `❌ Error processing bill transaction ${apiTransaction.transactionId}:`,
            error,
          );
          return null;
        }
      }),
    );
  } catch (error) {
    console.error("Error processing bill transactions:", error);
    return new NextResponse("Error processing bill transactions", {
      status: 500,
    });
  }

  // Filter results and prepare response
  try {
    const successfulResults = results.filter(
      (result: SerializedCreditCardTransaction | null) => result !== null,
    ) as SerializedCreditCardTransaction[];
    const failedResults = results.filter(
      (result: SerializedCreditCardTransaction | null) => result === null,
    );

    console.log("📊 Sync results:", {
      successful: successfulResults.length,
      failed: failedResults.length,
    });

    return NextResponse.json({
      message: "Bill transactions synced successfully",
      updatedCount: successfulResults.length,
      transactions: successfulResults,
      failedToUpdateCount: failedResults.length,
    });
  } catch (error) {
    console.error("Error preparing response:", error);
    return new NextResponse("Error preparing response", { status: 500 });
  }
}

// Get all bill transactions from the database
export async function GET(
  request: Request,
  { params }: { params: { accountId: string; billId: string } },
) {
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

  const { accountId, billId } = params;

  // Fetch bill transactions from database
  let transactions;
  try {
    transactions = await prisma.creditCardTransaction.findMany({
      where: {
        billId: billId,
        creditCard: {
          creditCardAccountId: accountId,
          userId: dbUser.id,
        },
      },
      orderBy: { transactionDateTime: "desc" },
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
  } catch (error) {
    console.error("Error fetching bill transactions from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Serialize and return transactions
  try {
    const serializedTransactions = transactions.map(
      serializeCreditCardTransaction,
    );
    return NextResponse.json(serializedTransactions);
  } catch (error) {
    console.error("Error serializing bill transactions:", error);
    return new NextResponse("Error serializing bill transactions", {
      status: 500,
    });
  }
}
