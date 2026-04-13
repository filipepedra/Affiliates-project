import { NextRequest, NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { requireUser } from "@/lib/auth-helpers";

export const dynamic = "force-dynamic";

const prisma = new PrismaClient();

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const limit = parseInt(searchParams.get("limit") || "50");
    const userId = searchParams.get("userId");

    // Se não há userId, buscar o usuário logado
    let targetUserId = userId;
    if (!targetUserId) {
      const authResult = await requireUser({
        request,
        routeGroup: "unified_transactions_recent",
      });
      if ("error" in authResult) {
        if (authResult.error.status === 404) {
          return NextResponse.json(
            {
              success: false,
              error: "Usuário não encontrado no banco de dados",
            },
            { status: 404 }
          );
        }
        return NextResponse.json(
          { success: false, error: "Usuário não autenticado" },
          { status: authResult.error.status === 403 ? 403 : 401 }
        );
      }
      targetUserId = authResult.user.id;
      console.log(
        `⚠️ userId não fornecido, usando usuário logado: ${targetUserId}`
      );
    }

    console.log(
      `🔍 Buscando ${limit} transações unificadas para userId: ${targetUserId}`
    );

    // Buscar transações unificadas (ambos os tipos)
    const transactions = await prisma.unifiedTransactions.findMany({
      where: {
        userId: targetUserId,
      },
      orderBy: {
        // Usar data financeira para manter parcelas no mês correto
        transactionDate: "desc",
      },
      take: limit,
    });

    console.log(`✅ Found ${transactions.length} unified transactions`);

    // Transformar para o formato esperado pelo frontend
    const formattedTransactions = transactions.map(tx => {
      const txWithNewFields = tx as typeof tx & {
        partiePersonType?: string | null;
        sameHolder?: boolean | null;
        bankName?: string | null;
        isBillPayment?: boolean | null;
        isInvestment?: boolean | null;
      };
      return {
        id: tx.id,
        // transactionDate já incorpora billPostDate para A_PRAZO
        transactionDate: tx.transactionDate?.toISOString(),
        transactionDateTime: tx.transactionDateTime.toISOString(),
        transactionName: tx.transactionName,
        payeeMCC: tx.payeeMcc,
        amount: {
          amount: tx.amount,
          currency: tx.currency,
        },
        creditDebitType: tx.creditDebitType,
        transactionType: tx.transactionType,
        paymentType: tx.paymentType,
        // Campos específicos do unifiedTransactions
        sourceType: tx.sourceType,
        isManual: tx.sourceType === "manual",
        manualTransactionId:
          tx.sourceType === "manual" ? tx.transactionId : null,
        partiePersonType: txWithNewFields.partiePersonType,
        sameHolder: txWithNewFields.sameHolder,
        bankName: txWithNewFields.bankName,
        isInstallment: tx.isInstallment,
        isBillPayment: txWithNewFields.isBillPayment,
        isInvestment: txWithNewFields.isInvestment,
        // Campos calculados
        monthYear: tx.monthYear,
        dayOfWeek: tx.dayOfWeek,
        amountAbs: tx.amountAbs,
      };
    });

    return NextResponse.json({
      success: true,
      data: formattedTransactions,
      total: transactions.length,
      message: `Carregadas ${transactions.length} transações unificadas`,
    });
  } catch (error) {
    console.error("❌ Error fetching unified transactions:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Erro desconhecido",
      },
      { status: 500 }
    );
  } finally {
    await prisma.$disconnect();
  }
}
