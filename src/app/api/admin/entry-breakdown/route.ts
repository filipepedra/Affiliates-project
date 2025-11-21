import { NextRequest, NextResponse } from "next/server";
import { subMonths, addMilliseconds } from "date-fns";
import { requireAdmin, resolveTargetUser } from "@/lib/admin/utils";
import { prisma } from "@/lib/prisma";
import { getCustomMonthPeriods } from "@/lib/transactions/date-utils";

const SALARY_CATEGORIES = [
  "Salário e Renda",
  "Salário",
  "Salario e Renda",
  "Salario",
];

export async function GET(request: NextRequest) {
  const adminResult = await requireAdmin();
  if ("error" in adminResult) {
    return adminResult.error;
  }

  const { searchParams } = new URL(request.url);
  const targetResult = await resolveTargetUser(searchParams);
  if ("error" in targetResult) {
    return targetResult.error;
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: targetResult.user.id },
      select: { monthStartDay: true },
    });

    const monthStartDay = user?.monthStartDay ?? 1;
    const periods = getCustomMonthPeriods(6, monthStartDay);
    const period = periods.at(-1);

    const fallbackStart = subMonths(new Date(), 1);
    const fallbackEnd = addMilliseconds(new Date(), 0);

    const rangeStart = period?.start ?? fallbackStart;
    const rangeEnd = period?.end ?? fallbackEnd;

    const regularTransactions = await prisma.unifiedTransactions.findMany({
      where: {
        userId: targetResult.user.id,
        creditDebitType: "CREDITO",
        sameHolder: false,
        isInvestment: false,
        isBillPayment: false,
        transactionDateTime: {
          gte: rangeStart,
          lte: rangeEnd,
        },
      },
      orderBy: { transactionDateTime: "desc" },
      select: {
        id: true,
        transactionName: true,
        amount: true,
        category: true,
        transactionDateTime: true,
      },
    });

    const salaryCategoryFilters = SALARY_CATEGORIES.map(name => ({
      category: { equals: name, mode: "insensitive" as const },
    }));

    const salaryTransactions = await prisma.unifiedTransactions.findMany({
      where: {
        userId: targetResult.user.id,
        creditDebitType: "CREDITO",
        sameHolder: true,
        isInvestment: false,
        isBillPayment: false,
        transactionDateTime: {
          gte: rangeStart,
          lte: rangeEnd,
        },
        OR: salaryCategoryFilters,
      },
      orderBy: { transactionDateTime: "desc" },
      select: {
        id: true,
        transactionName: true,
        amount: true,
        transactionDateTime: true,
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        period: {
          start: rangeStart.toISOString(),
          end: rangeEnd.toISOString(),
          label: period?.label ?? "Último mês",
        },
        regularTransactions: regularTransactions.map(tx => ({
          id: tx.id,
          transactionName: tx.transactionName,
          amount: Math.abs(tx.amount),
          category: tx.category,
          transactionDateTime: tx.transactionDateTime.toISOString(),
        })),
        salaryTransactions: salaryTransactions.map(tx => ({
          id: tx.id,
          transactionName: tx.transactionName,
          amount: Math.abs(tx.amount),
          transactionDateTime: tx.transactionDateTime.toISOString(),
        })),
      },
    });
  } catch (error) {
    console.error("Erro ao buscar entradas (admin):", error);
    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}
