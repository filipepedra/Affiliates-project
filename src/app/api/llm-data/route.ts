import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import {
  getLastCompleteMonthStart,
  getLastCompleteMonthEnd,
} from "@/lib/utils";

export async function GET() {
  try {
    // Get current user from Clerk
    const session = await auth();

    if (!session?.userId) {
      return NextResponse.json(
        { error: "Usuário não autenticado" },
        { status: 401 }
      );
    }

    // Get user from database
    const dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      return NextResponse.json(
        { error: "Usuário não encontrado no banco de dados" },
        { status: 404 }
      );
    }

    // Filter: transactions from the last complete month only
    const filterDateStart = getLastCompleteMonthStart();
    const filterDateEnd = getLastCompleteMonthEnd();
    const filterDateFormatted = filterDateStart.toLocaleDateString("pt-BR", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });

    // Fetch unified credit card transactions from database filtered by date range
    const transactions = await prisma.unifiedTransactions.findMany({
      where: {
        userId: dbUser.id,
        sourceType: "credit_card",
        transactionDate: {
          gte: filterDateStart,
          lte: filterDateEnd,
        },
      },
      // Ordena por competência; usa chargeNumber como desempate para parcelas (adiantamento pode igualar datas)
      orderBy: [
        { transactionDate: "desc" },
        { chargeNumber: "asc" },
      ],
    });

    // Map to payload compatible with existing UI expectations
    const serializedTransactions = transactions.map(tx => ({
      id: tx.transactionId,
      transactionId: tx.transactionId,
      transactionName: tx.transactionName,
      creditDebitType: tx.creditDebitType,
      transactionType: tx.transactionType,
      paymentType: tx.paymentType,
      feeType: tx.feeType,
      otherCreditsType: tx.otherCreditsType,
      chargeIdentificator: tx.chargeIdentificator,
      chargeNumber: tx.chargeNumber,
      amount: {
        amount: tx.amount,
        currency: tx.currency ?? "BRL",
      },
      brazilianAmount: {
        amount: tx.brazilianAmount ?? tx.amount,
        currency: "BRL",
      },
      transactionDate: tx.transactionDate,
      transactionDateTime: tx.transactionDateTime,
      payeeMCC: tx.payeeMcc,
      organization: {
        name: tx.bankName,
        logo: null,
      },
    }));

    console.log(
      `[LLM-DATA] Found ${serializedTransactions.length} transactions for user ${dbUser.id}`
    );

    // Calculate summary statistics
    const totalSpent = serializedTransactions
      .filter(tx => tx.creditDebitType === "DEBITO")
      .reduce((sum: number, tx) => sum + (tx.amount.amount as number), 0);

    const totalCredits = serializedTransactions
      .filter(tx => tx.creditDebitType === "CREDITO")
      .reduce((sum: number, tx) => sum + (tx.amount.amount as number), 0);

    // Group by merchant categories (MCC)
    const mccGroups: { [key: string]: { total: number; count: number } } = {};
    serializedTransactions.forEach(tx => {
      if (tx.creditDebitType === "DEBITO" && tx.payeeMCC) {
        const mcc = tx.payeeMCC.toString();
        if (!mccGroups[mcc]) {
          mccGroups[mcc] = { total: 0, count: 0 };
        }
        mccGroups[mcc].total += tx.amount.amount as number;
        mccGroups[mcc].count += 1;
      }
    });

    const topMCCs = Object.entries(mccGroups)
      .sort(([, a], [, b]) => b.total - a.total)
      .slice(0, 5)
      .map(([mcc, data]) => ({
        mcc,
        total: data.total,
        count: data.count,
      }));

    return NextResponse.json({
      creditCardTransactions: serializedTransactions,
      totalSpent,
      totalCredits,
      topMCCs,
      filterDate: filterDateStart.toISOString(),
      filterDateFormatted,
    });
  } catch (error) {
    console.error("Error fetching LLM data:", error);
    return NextResponse.json(
      { error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}
