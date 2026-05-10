import { NextResponse } from "next/server";
import { creditCardsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import {
  CreditCardTransactionCreditDebitType,
  CreditCardTransactionFeeType,
  CreditCardTransactionOtherCreditsType,
  CreditCardTransactionPaymentType,
  CreditCardTransactionTransactionType,
} from "@prisma/client";
import {
  serializeCreditCardTransaction,
  SerializedCreditCardTransaction,
} from "@/lib/serializers/credit-card-transaction";
import { logOpenFinanceError } from "@/open-finance/helper";
import {
  getLatestTransactionTimestampMs,
  shouldAdvanceCursor,
} from "@/lib/sync-cursor";

// Sync credit card bill transactions from the Open Finance API to the database
export async function POST(
  request: Request,
  { params }: { params: { accountId: string; billId: string } }
) {
  const uniqueId = Math.random().toString(36).substring(2, 12);
  console.log(
    `[${uniqueId}] 🔍 Starting POST /api/credit-card/accounts/[accountId]/bills/[billId]/transactions`,
    params.accountId,
    params.billId
  );

  // Handle authentication and authorization
  let session;
  try {
    session = await auth();
    if (!session?.userId) {
      console.log("❌ Unauthorized: No session found");
      return new NextResponse("Não autorizado", { status: 401 });
    }
  } catch (error) {
    console.error("Error authenticating user:", error);
    return new NextResponse("Erro de autenticação", { status: 401 });
  }

  const { accountId, billId } = params;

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
  } catch (error) {
    console.error("Error fetching user from database:", error);
    return new NextResponse("Erro no banco de dados", { status: 500 });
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
      console.log(
        `[${uniqueId}] ❌ Credit card not found or doesn't belong to user`
      );
      return new NextResponse("Cartão de crédito não encontrado", {
        status: 404,
      });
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
      console.log(`[${uniqueId}] ❌ Bill not found or doesn't belong to user`);
      return new NextResponse("Fatura não encontrada", { status: 404 });
    }
  } catch (error) {
    console.error(
      `[${uniqueId}] Error fetching credit card or bill from database:`,
      error
    );
    return new NextResponse("Erro no banco de dados", { status: 500 });
  }

  // Fetch bill transactions from API
  let apiTransactions;
  try {
    console.log(`[${uniqueId}] 🔄 Fetching bill transactions from API...`);
    apiTransactions = await creditCardsApi.getBillTransactions(
      creditCard.consentId,
      creditCard.creditCardAccountId,
      billId
    );
    console.log(
      `[${uniqueId}] ✅ Found ${apiTransactions.length} bill transactions from API`
    );
  } catch (error) {
    logOpenFinanceError(
      `[${uniqueId}] Error fetching bill transactions from API`,
      error
    );
    return new NextResponse(
      "[Erro Open Finance] Erro ao buscar transações da fatura",
      { status: 500 }
    );
  }

  const latestTransactionDateTimeMs =
    getLatestTransactionTimestampMs(apiTransactions);

  const transactionBillIds = Array.from(
    new Set(
      apiTransactions
        .map(apiTransaction => apiTransaction.billId)
        .filter((apiTransactionBillId): apiTransactionBillId is string =>
          Boolean(apiTransactionBillId)
        )
    )
  );
  const persistedBills =
    transactionBillIds.length > 0
      ? await prisma.creditCardBill.findMany({
          where: {
            creditCardId: creditCard.id,
            billId: { in: transactionBillIds },
          },
          select: { id: true, billId: true },
        })
      : [];
  const creditCardBillIdByExternalBillId = new Map(
    persistedBills.map(persistedBill => [
      persistedBill.billId,
      persistedBill.id,
    ])
  );

  // Process each transaction
  let results;
  try {
    results = await Promise.all(
      apiTransactions.map(async apiTransaction => {
        try {
          console.log(
            `[${uniqueId}] 📝 Processing bill transaction: ${apiTransaction.transactionId}`
          );

          const transactionBillId = apiTransaction.billId ?? null;
          const creditCardBillId = transactionBillId
            ? creditCardBillIdByExternalBillId.get(transactionBillId)
            : undefined;
          const billIdExists = !!creditCardBillId;

          const data = {
            identificationNumber: apiTransaction.identificationNumber,
            transactionName: apiTransaction.transactionName,
            billId: billIdExists ? transactionBillId : null,
            creditCardBillId: creditCardBillId ?? null,
            billIdPlaceholder: transactionBillId,
            creditDebitType:
              apiTransaction.creditDebitType as CreditCardTransactionCreditDebitType,
            transactionType:
              apiTransaction.transactionType as CreditCardTransactionTransactionType,
            transactionalAdditionalInfo:
              apiTransaction.transactionalAdditionalInfo,
            paymentType:
              apiTransaction.paymentType as CreditCardTransactionPaymentType,
            feeType: apiTransaction.feeType as CreditCardTransactionFeeType,
            feeTypeAdditionalInfo: apiTransaction.feeTypeAdditionalInfo,
            otherCreditsType:
              apiTransaction.otherCreditsType as CreditCardTransactionOtherCreditsType,
            otherCreditsAdditionalInfo:
              apiTransaction.otherCreditsAdditionalInfo,
            chargeIdentificator: apiTransaction.chargeIdentificator,
            chargeNumber: apiTransaction.chargeNumber,
            brazilianAmount: parseFloat(apiTransaction.brazilianAmount.amount),
            brazilianAmountCurrency: apiTransaction.brazilianAmount.currency,
            amount: parseFloat(apiTransaction.amount.amount),
            currency: apiTransaction.amount.currency,
            transactionDateTime: apiTransaction.transactionDateTime,
            // NOTE: The billPostDate is a date without time, so we need to set it to 00:00:00
            billPostDate: apiTransaction.billPostDate
              ? new Date(`${apiTransaction.billPostDate}T00:00:00`)
              : null,
            payeeMCC: apiTransaction.payeeMCC,
          };

          const result = await prisma.creditCardTransaction.upsert({
            where: {
              creditCardId_transactionId: {
                creditCardId: creditCard.id,
                transactionId: apiTransaction.transactionId,
              },
            },
            create: {
              transactionId: apiTransaction.transactionId,
              userId: dbUser.id,
              creditCardId: creditCard.id,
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
            `[${uniqueId}] ✅ Successfully upserted bill transaction: ${apiTransaction.transactionId}`
          );
          return serializeCreditCardTransaction(result);
        } catch (error) {
          console.error(
            `[${uniqueId}] ❌ Error processing bill transaction ${apiTransaction.transactionId}:`,
            error
          );
          return null;
        }
      })
    );
  } catch (error) {
    console.error(`[${uniqueId}] Error processing bill transactions:`, error);
    return new NextResponse("Erro ao processar transações da fatura", {
      status: 500,
    });
  }

  // Update credit card's lastTransactionSync/Update
  try {
    console.log(
      `[${uniqueId}] 🔄 Updating credit card's lastTransactionSync/Update...`
    );
    const shouldAdvanceLastTransactionUpdate = shouldAdvanceCursor(
      latestTransactionDateTimeMs,
      creditCard.lastTransactionUpdate
    );

    await prisma.creditCard.update({
      where: { id: creditCard.id },
      data: {
        lastTransactionSync: new Date(),
        ...(shouldAdvanceLastTransactionUpdate
          ? { lastTransactionUpdate: new Date(latestTransactionDateTimeMs) }
          : {}),
      },
    });
    console.log(
      `[${uniqueId}] ✅ Successfully updated lastTransactionSync (and lastTransactionUpdate=${shouldAdvanceLastTransactionUpdate})`
    );
  } catch (error) {
    console.error(
      `[${uniqueId}] ❌ Error updating credit card's lastTransactionSync/Update:`,
      error
    );
    return new NextResponse("Erro no banco de dados", { status: 500 });
  }

  // Filter results and prepare response
  try {
    const successfulResults = results.filter(
      (result: SerializedCreditCardTransaction | null) => result !== null
    ) as SerializedCreditCardTransaction[];
    const failedResults = results.filter(
      (result: SerializedCreditCardTransaction | null) => result === null
    );

    console.log(`[${uniqueId}] 📊 Sync results:`, {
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
  { params }: { params: { accountId: string; billId: string } }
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

  const { accountId, billId } = params;

  let bill;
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
      return new NextResponse("Fatura não encontrada", { status: 404 });
    }

    bill = await prisma.creditCardBill.findFirst({
      where: {
        billId,
        creditCardId: creditCard.id,
      },
      select: { id: true, creditCardId: true },
    });

    if (!bill) {
      return new NextResponse("Fatura não encontrada", { status: 404 });
    }
  } catch (error) {
    console.error("Error fetching credit card bill from database:", error);
    return new NextResponse("Erro no banco de dados", { status: 500 });
  }

  // Fetch bill transactions from database
  let transactions;
  try {
    transactions = await prisma.creditCardTransaction.findMany({
      where: {
        creditCardBillId: bill.id,
        creditCardId: bill.creditCardId,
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
    return new NextResponse("Erro no banco de dados", { status: 500 });
  }

  // Serialize and return transactions
  try {
    const serializedTransactions = transactions.map(
      serializeCreditCardTransaction
    );
    return NextResponse.json(serializedTransactions);
  } catch (error) {
    console.error("Error serializing bill transactions:", error);
    return new NextResponse("Erro ao serializar transações da fatura", {
      status: 500,
    });
  }
}
