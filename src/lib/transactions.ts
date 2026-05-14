import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { serializeTransaction } from "@/lib/serializers";
import { Links, Transaction } from "@/open-finance/api";
import {
  getLatestTransactionTimestampMs,
  shouldAdvanceCursor,
} from "@/lib/sync-cursor";
import { resolveUserAccountAccessByClerkId } from "@/lib/user-account-access";

type UpdateTransactionsParams = {
  accountId: string;
  getTransactionsFn: (
    consentId: string,
    accountId: string,
    searchParams?: URLSearchParams,
    next?: string
  ) => Promise<{ data: Transaction[]; links: Links }>;
  errorMessage: string;
  successMessage: string;
  searchParams?: URLSearchParams;
  next?: string;
};

export async function updateTransactions({
  accountId,
  getTransactionsFn,
  errorMessage,
  successMessage,
  searchParams,
  next,
}: UpdateTransactionsParams) {
  console.log("Starting transaction update request");

  // Handle authentication and authorization
  let session;
  try {
    session = await auth();
    if (!session?.userId) {
      console.log("Unauthorized transaction update request");
      return new NextResponse("Não autorizado", { status: 401 });
    }
    console.log("Authenticated transaction update request");
  } catch (error) {
    console.error("❌ Error authenticating user:", error);
    return new NextResponse("Erro de autenticação", { status: 401 });
  }

  // Get user and account from database
  let account;
  let dbUser;
  let consentId;
  try {
    const resolved = await resolveUserAccountAccessByClerkId(
      session.userId,
      accountId
    );
    dbUser = resolved.user;

    if (!dbUser) {
      console.log("User not found for transaction update request");
      return new NextResponse("Usuário não encontrado", { status: 404 });
    }

    if (!resolved.accountAccess) {
      return new NextResponse("Conta não encontrada", { status: 404 });
    }

    account = resolved.accountAccess.account;
    consentId = resolved.accountAccess.consentId;
    console.log("Resolved account access for transaction update");
  } catch (error) {
    console.error("❌ Error fetching user and account:", error);
    return new NextResponse("Erro no banco de dados", { status: 500 });
  }

  // Fetch transactions from API
  let transactions: Transaction[];
  let links: Links;
  try {
    console.log("Fetching transactions from Open Finance API");
    const data = await getTransactionsFn(
      consentId,
      account.accountId,
      searchParams,
      next
    );
    transactions = data.data;
    links = data.links;
    console.log("Fetched transactions from Open Finance API", {
      transactionCount: transactions.length,
    });
  } catch (error) {
    console.error("[Open Finance Error] Error fetching transactions:", error);
    return new NextResponse(`[Open Finance Error] ${errorMessage}`, {
      status: 500,
    });
  }

  const latestTransactionDateTimeMs =
    getLatestTransactionTimestampMs(transactions);

  // Update transactions in database
  let updatedTransactions;
  try {
    console.log("Updating transactions in database", {
      transactionCount: transactions.length,
    });
    updatedTransactions = await Promise.all(
      transactions.map(async transaction => {
        const data = {
          completedAuthorisedPaymentType:
            transaction.completedAuthorisedPaymentType,
          creditDebitType: transaction.creditDebitType,
          transactionName: transaction.transactionName,
          type: transaction.type,
          amount: parseFloat(transaction.transactionAmount.amount),
          currency: transaction.transactionAmount.currency,
          transactionDateTime: transaction.transactionDateTime,
          partieCnpjCpf: transaction?.partieCnpjCpf,
          partiePersonType: transaction?.partiePersonType,
          partieCompeCode: transaction?.partieCompeCode,
          partieBranchCode: transaction?.partieBranchCode,
          partieNumber: transaction?.partieNumber,
          partieCheckDigit: transaction?.partieCheckDigit,
          accountId: account.accountId,
          accountDbId: account.id,
        };

        return prisma.transaction.upsert({
          where: {
            accountDbId_transactionId: {
              accountDbId: account.id,
              transactionId: transaction.transactionId,
            },
          },
          create: {
            transactionId: transaction.transactionId,
            ...data,
          },
          update: {
            ...data,
          },
        });
      })
    );
    console.log("Successfully updated transactions", {
      transactionCount: updatedTransactions.length,
    });
  } catch (error) {
    console.error("❌ Error updating transactions in database:", error);
    return new NextResponse("Erro no banco de dados", { status: 500 });
  }

  // Update account's lastTransactionUpdate
  try {
    console.log("Updating account transaction sync cursor");
    const shouldAdvanceLastTransactionUpdate = shouldAdvanceCursor(
      latestTransactionDateTimeMs,
      account.lastTransactionUpdate
    );

    await prisma.account.update({
      where: { id: account.id },
      data: {
        lastTransactionSync: new Date(),
        ...(shouldAdvanceLastTransactionUpdate
          ? { lastTransactionUpdate: new Date(latestTransactionDateTimeMs) }
          : {}),
      },
    });
    console.log("Successfully updated account transaction sync cursor", {
      advancedLastTransactionUpdate: shouldAdvanceLastTransactionUpdate,
    });
  } catch (error) {
    console.error(
      "❌ Error updating account's lastTransactionSync/Update:",
      error
    );
    return new NextResponse("Erro no banco de dados", { status: 500 });
  }

  // Serialize and return transactions
  try {
    console.log("Serializing updated transactions");
    const serializedTransactions =
      updatedTransactions.map(serializeTransaction);
    console.log("Successfully serialized transactions");

    return NextResponse.json({
      message: successMessage,
      transactions: serializedTransactions,
      links,
    });
  } catch (error) {
    console.error("❌ Error serializing transactions:", error);
    return new NextResponse("Erro ao processar transações", { status: 500 });
  }
}
