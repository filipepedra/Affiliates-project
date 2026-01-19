import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { ConsentStatus } from "@prisma/client";

export const dynamic = "force-dynamic";




export async function GET(request: NextRequest) {
  try {
    // Verificar autenticação
    const session = await auth();
    if (!session?.userId) {
      return new NextResponse("Não autorizado", { status: 401 });
    }

    // Buscar usuário no banco
    const dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      return new NextResponse("Usuário não encontrado", { status: 404 });
    }

    // Obter limite e userId da query string
    const { searchParams } = new URL(request.url);
    const limit = Math.min(parseInt(searchParams.get("limit") || "100"), 1000);
    const targetUserId = searchParams.get("userId");

    // Determinar qual usuário buscar
    let userIdToSearch = dbUser.id;
    if (targetUserId) {
      // Buscar usuário pelo Clerk ID
      const targetUser = await prisma.user.findUnique({
        where: { clerkId: targetUserId },
      });

      if (!targetUser) {
        return NextResponse.json(
          { success: false, error: "Usuário não encontrado" },
          { status: 404 }
        );
      }

      userIdToSearch = targetUser.id;
    }

    // Buscar transações mais recentes do usuário
    const transactions = await prisma.creditCardTransaction.findMany({
      where: {
        creditCard: {
          userId: userIdToSearch,
          consent: { status: ConsentStatus.AUTHORISED },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
      take: limit,
      select: {
        id: true,
        transactionId: true,
        createdAt: true,
        transactionName: true,
        payeeMCC: true,
        amount: true,
        currency: true,
        transactionDateTime: true,
        creditDebitType: true,
        transactionType: true,
        transactionalAdditionalInfo: true,
        paymentType: true,
      },
    });

    // Mapear para formato simples sem usar serializer
    const simplifiedTransactions = transactions.map(transaction => ({
      id: transaction.id,
      transactionId: transaction.transactionId,
      createdAt: transaction.createdAt.toISOString(),
      transactionDateTime: transaction.transactionDateTime.toISOString(),
      transactionName: transaction.transactionName,
      payeeMCC: transaction.payeeMCC,
      amount: {
        amount: transaction.amount,
        currency: transaction.currency,
      },
      creditDebitType: transaction.creditDebitType,
      transactionType: transaction.transactionType,
      transactionalAdditionalInfo: transaction.transactionalAdditionalInfo,
      paymentType: transaction.paymentType,
    }));

    console.log(
      `📊 Retornando ${simplifiedTransactions.length} transações recentes (limite: ${limit}) para teste de categorização${
        targetUserId ? ` - User: ${targetUserId}` : ""
      }`
    );

    return NextResponse.json({
      success: true,
      data: simplifiedTransactions,
      count: simplifiedTransactions.length,
    });
  } catch (error) {
    console.error("❌ Error fetching recent transactions:", error);
    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}
