import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { serializeCreditCardTransaction } from "@/lib/serializers/credit-card-transaction";
import { CreditCardTransaction, Links } from "@/open-finance/api";
import {
  CreditCardTransactionCreditDebitType,
  CreditCardTransactionFeeType,
  CreditCardTransactionOtherCreditsType,
  CreditCardTransactionPaymentType,
  CreditCardTransactionTransactionType,
} from "@prisma/client";
import { getLatestTransactionTimestampMs, shouldAdvanceCursor } from "@/lib/sync-cursor";

type UpdateCreditCardTransactionsParams = {
  accountId: string;
  getTransactionsFn: (
    consentId: string,
    accountId: string,
    searchParams?: URLSearchParams,
    next?: string
  ) => Promise<{ data: CreditCardTransaction[]; links: Links }>;
  errorMessage: string;
  successMessage: string;
  searchParams?: URLSearchParams;
  next?: string;
};

export async function updateCreditCardTransactions({
  accountId,
  getTransactionsFn,
  errorMessage,
  successMessage,
  searchParams,
  next,
}: UpdateCreditCardTransactionsParams) {
  console.log(
    `🔄 Starting credit card transaction update for account ${accountId}`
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
    console.error("❌ Error authenticating user:", error);
    return new NextResponse("Erro de autenticação", { status: 401 });
  }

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
    console.error("❌ Error fetching user from database:", error);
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
      include: {
        bills: true,
      },
    });

    if (!creditCard) {
      console.log("❌ Credit card not found or doesn't belong to user");
      return new NextResponse("Não autorizado", { status: 401 });
    }
    console.log("✅ Found credit card:", accountId);
  } catch (error) {
    console.error("❌ Error fetching credit card from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Fetch transactions from API
  let apiTransactions: CreditCardTransaction[];
  let links: Links;
  try {
    console.log("🔄 Fetching credit card transactions from API...");
    const data = await getTransactionsFn(
      creditCard.consentId,
      creditCard.creditCardAccountId,
      searchParams,
      next
    );

    apiTransactions = data.data;
    links = data.links;
    console.log(`✅ Found ${apiTransactions.length} transactions from API`);
  } catch (error) {
    console.error(
      `[Open Finance Error] ❌ Error fetching transactions for credit card ${accountId}:`,
      error
    );
    return new NextResponse(`[Open Finance Error] ${errorMessage}`, {
      status: 500,
    });
  }

  const latestTransactionDateTimeMs = getLatestTransactionTimestampMs(
    apiTransactions
  );

  // Update transactions in database
  let updatedTransactions;
  let newTransactionsCount = 0;
  try {
    const transactionIds = apiTransactions.map(t => t.transactionId);
    if (transactionIds.length > 0) {
      const existing = await prisma.creditCardTransaction.findMany({
        where: { transactionId: { in: transactionIds } },
        select: { transactionId: true },
      });
      const existingIds = new Set(existing.map(e => e.transactionId));
      newTransactionsCount = transactionIds.filter(
        id => !existingIds.has(id)
      ).length;
    }

    console.log("🔄 Updating credit card transactions in database...");
    updatedTransactions = await Promise.all(
      apiTransactions.map(async apiTransaction => {
        console.log(
          `📝 Processing transaction: ${apiTransaction.transactionId}`
        );

        const data = {
          transactionId: apiTransaction.transactionId,
          identificationNumber: apiTransaction.identificationNumber,
          transactionName: apiTransaction.transactionName,
          // Only add billId if it exists in the database
          billId:
            creditCard.bills.find(bill => bill.billId === apiTransaction.billId)
              ?.billId || null,
          // Always add billIdPlaceholder (even if not in database yet, so we can save transaction)
          billIdPlaceholder: apiTransaction.billId || null,
          creditDebitType:
            apiTransaction.creditDebitType as CreditCardTransactionCreditDebitType,
          transactionType:
            apiTransaction.transactionType as CreditCardTransactionTransactionType,
          transactionalAdditionalInfo:
            apiTransaction.transactionalAdditionalInfo || null,
          paymentType:
            (apiTransaction.paymentType as CreditCardTransactionPaymentType) ||
            null,
          feeType:
            (apiTransaction.feeType as CreditCardTransactionFeeType) || null,
          feeTypeAdditionalInfo: apiTransaction.feeTypeAdditionalInfo || null,
          otherCreditsType:
            (apiTransaction.otherCreditsType as CreditCardTransactionOtherCreditsType) ||
            null,
          otherCreditsAdditionalInfo:
            apiTransaction.otherCreditsAdditionalInfo || null,
          chargeIdentificator: apiTransaction.chargeIdentificator || null,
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
          payeeMCC: apiTransaction.payeeMCC || null,
        };

        return prisma.creditCardTransaction.upsert({
          where: { transactionId: apiTransaction.transactionId },
          create: {
            creditCardAccountId: creditCard.creditCardAccountId,
            userId: dbUser.id,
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
      })
    );
    console.log(
      `✅ Successfully updated ${updatedTransactions.length} credit card transactions`
    );
  } catch (error) {
    console.error(
      "❌ Error updating credit card transactions in database:",
      error
    );
    return new NextResponse("Database error", { status: 500 });
  }

  // Update credit card's lastTransactionUpdate
  try {
    console.log("🔄 Updating credit card's lastTransactionSync/Update...");
    const shouldAdvanceLastTransactionUpdate = shouldAdvanceCursor(
      latestTransactionDateTimeMs,
      creditCard.lastTransactionUpdate
    );

    await prisma.creditCard.update({
      where: { creditCardAccountId: creditCard.creditCardAccountId },
      data: {
        lastTransactionSync: new Date(),
        ...(shouldAdvanceLastTransactionUpdate
          ? { lastTransactionUpdate: new Date(latestTransactionDateTimeMs) }
          : {}),
      },
    });
    console.log(
      `✅ Successfully updated lastTransactionSync (and lastTransactionUpdate=${shouldAdvanceLastTransactionUpdate})`
    );
  } catch (error) {
    console.error(
      "❌ Error updating credit card's lastTransactionSync/Update:",
      error
    );
    return new NextResponse("Database error", { status: 500 });
  }

  // Serialize and return transactions
  try {
    console.log("🔄 Serializing credit card transactions...");
    const serializedTransactions = updatedTransactions.map(
      serializeCreditCardTransaction
    );
    console.log("✅ Successfully serialized credit card transactions");

    return NextResponse.json({
      message: successMessage,
      updatedCount: serializedTransactions.length,
      transactions: serializedTransactions,
      failedToUpdateCount: 0,
      links,
    });
  } catch (error) {
    console.error("❌ Error serializing credit card transactions:", error);
    return new NextResponse("Error processing transactions", { status: 500 });
  }
}
