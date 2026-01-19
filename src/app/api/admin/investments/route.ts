import { NextRequest, NextResponse } from "next/server";
import { subMonths } from "date-fns";
import * as Sentry from "@sentry/nextjs";
import { requireAdmin, resolveTargetUser } from "@/lib/admin/utils";
import { prisma } from "@/lib/prisma";
import { getCustomMonthPeriods } from "@/lib/transactions/date-utils";

export const dynamic = "force-dynamic";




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
    const earliestDate = periods[0]?.start ?? subMonths(new Date(), 5);

    const transactions = await prisma.unifiedTransactions.findMany({
      where: {
        userId: targetResult.user.id,
        isInvestment: true,
        transactionDateTime: {
          gte: earliestDate,
        },
      },
      select: {
        amount: true,
        creditDebitType: true,
        transactionDateTime: true,
      },
    });

    const periodTotals = periods.map(period => ({
      period,
      invested: 0,
      rescued: 0,
    }));

    transactions.forEach(tx => {
      const txDate = new Date(tx.transactionDateTime);
      const index = periods.findIndex(
        period => txDate >= period.start && txDate <= period.end
      );

      if (index === -1) {
        return;
      }

      const value = Math.abs(tx.amount);
      if (tx.creditDebitType === "DEBITO") {
        periodTotals[index].invested += value;
      } else {
        periodTotals[index].rescued += value;
      }
    });

    const data = periodTotals.map(entry => ({
      month: entry.period.start.toISOString(),
      label: entry.period.label,
      invested: entry.invested,
      rescued: entry.rescued,
      net: entry.invested - entry.rescued,
    }));

    return NextResponse.json({
      success: true,
      data,
    });
  } catch (error) {
    Sentry.captureException(error, {
      tags: { route: "admin-investments" },
    });
    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}
