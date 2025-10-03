import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getLastCompleteMonthStart,
  getLastCompleteMonthEnd,
} from "@/lib/utils";

export async function POST() {
  try {
    const session = await auth();
    if (!session?.userId) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      return NextResponse.json(
        { error: "Usuário não encontrado" },
        { status: 404 }
      );
    }

    const filterDateStart = getLastCompleteMonthStart();
    const filterDateEnd = getLastCompleteMonthEnd();

    // Consultas SQL otimizadas para dados de boas-vindas
    const [
      totalSpent,
      totalCredits,
      transactionCount,
      topCategories,
      recentTransactions,
      monthlyTrend,
    ] = await Promise.all([
      // Total gasto no mês
      prisma.unifiedTransactions.aggregate({
        where: {
          userId: dbUser.id,
          creditDebitType: "DEBITO",
          transactionDate: {
            gte: filterDateStart,
            lte: filterDateEnd,
          },
        },
        _sum: { amount: true },
      }),

      // Total de créditos no mês
      prisma.unifiedTransactions.aggregate({
        where: {
          userId: dbUser.id,
          creditDebitType: "CREDITO",
          transactionDate: {
            gte: filterDateStart,
            lte: filterDateEnd,
          },
        },
        _sum: { amount: true },
      }),

      // Contagem de transações
      prisma.unifiedTransactions.count({
        where: {
          userId: dbUser.id,
          transactionDate: {
            gte: filterDateStart,
            lte: filterDateEnd,
          },
        },
      }),

      // Top 3 categorias por MCC
      prisma.unifiedTransactions.groupBy({
        by: ["payeeMcc"],
        where: {
          userId: dbUser.id,
          creditDebitType: "DEBITO",
          payeeMcc: { not: null },
          transactionDate: {
            gte: filterDateStart,
            lte: filterDateEnd,
          },
        },
        _sum: { amount: true },
        _count: { id: true },
        orderBy: { _sum: { amount: "desc" } },
        take: 3,
      }),

      // Transações recentes
      prisma.unifiedTransactions.findMany({
        where: {
          userId: dbUser.id,
          transactionDate: {
            gte: filterDateStart,
            lte: filterDateEnd,
          },
        },
        orderBy: { transactionDate: "desc" },
        take: 5,
        select: {
          transactionName: true,
          amount: true,
          creditDebitType: true,
          payeeMcc: true,
          transactionDate: true,
        },
      }),

      // Tendência mensal (comparar com mês anterior)
      prisma.unifiedTransactions.aggregate({
        where: {
          userId: dbUser.id,
          creditDebitType: "DEBITO",
          transactionDate: {
            gte: new Date(
              filterDateStart.getFullYear(),
              filterDateStart.getMonth() - 1,
              1
            ),
            lt: filterDateStart,
          },
        },
        _sum: { amount: true },
      }),
    ]);

    const data = {
      totalSpent: totalSpent._sum.amount || 0,
      totalCredits: totalCredits._sum.amount || 0,
      transactionCount,
      topCategories: topCategories.map(cat => ({
        mcc: cat.payeeMcc,
        total: cat._sum.amount || 0,
        count: cat._count.id,
      })),
      recentTransactions,
      previousMonthSpent: monthlyTrend._sum.amount || 0,
      monthName: filterDateStart.toLocaleDateString("pt-BR", {
        month: "long",
        timeZone: "UTC",
      }),
      hasData: transactionCount > 0,
    };

    return NextResponse.json({
      success: true,
      data,
    });
  } catch (error) {
    console.error("Erro ao buscar dados de boas-vindas:", error);
    return NextResponse.json(
      { error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}
