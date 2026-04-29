import { UNCATEGORIZED_LABEL } from "@/lib/constants/category-labels";
import { normalizeCategoryForDisplay } from "@/lib/categories/category-display";
import { prisma } from "@/lib/prisma";

export type HistoricalExpenseBaseline = {
  periodKey: string;
  totalExpensesCents: number;
  weeklyAverageCents: number;
  byCategory: Record<
    string,
    {
      label: string;
      totalCents: number;
      weeklyAverageCents: number;
    }
  >;
};

function normalizeCategory(category: string | null | undefined): string {
  const normalized = normalizeCategoryForDisplay(category?.trim());
  return normalized || UNCATEGORIZED_LABEL;
}

export async function fetchMonthlyExpenseBaseline(
  userId: string,
  referenceDate: Date
): Promise<HistoricalExpenseBaseline | null> {
  const refYear = referenceDate.getUTCFullYear();
  const refMonth = referenceDate.getUTCMonth(); // 0-indexed

  const prevYear = refMonth === 0 ? refYear - 1 : refYear;
  const prevMonth = refMonth === 0 ? 11 : refMonth - 1; // 0-indexed

  const periodStart = new Date(Date.UTC(prevYear, prevMonth, 1));
  const periodEnd = new Date(
    Date.UTC(prevYear, prevMonth + 1, 0, 23, 59, 59, 999)
  );
  const periodKey = `${prevYear}-${String(prevMonth + 1).padStart(2, "0")}`;

  const rows = await prisma.unifiedTransactions.findMany({
    where: {
      userId,
      creditDebitType: "DEBITO",
      sameHolder: false,
      isBillPayment: false,
      isInvestment: false,
      transactionDate: {
        gte: periodStart,
        lte: periodEnd,
      },
    },
    select: {
      amount: true,
      brazilianAmount: true,
      category: true,
    },
  });

  if (rows.length === 0) {
    return null;
  }

  let totalExpensesCents = 0;
  const byCategoryMap = new Map<
    string,
    { label: string; totalCents: number }
  >();

  for (const row of rows) {
    const rawAmount = row.brazilianAmount ?? row.amount;
    const amountCents = Math.round(Math.abs(rawAmount) * 100);
    totalExpensesCents += amountCents;

    const label = normalizeCategory(row.category);
    if (label === UNCATEGORIZED_LABEL) {
      continue;
    }

    const existing = byCategoryMap.get(label);
    if (existing) {
      existing.totalCents += amountCents;
    } else {
      byCategoryMap.set(label, { label, totalCents: amountCents });
    }
  }

  const byCategory: HistoricalExpenseBaseline["byCategory"] = {};
  for (const [key, entry] of byCategoryMap.entries()) {
    byCategory[key] = {
      label: entry.label,
      totalCents: entry.totalCents,
      // Deliberate approximation: monthly total ÷ 4 rather than ÷ actual weeks.
      // Simpler and consistent with the classifier's intent of a rough baseline.
      weeklyAverageCents: Math.round(entry.totalCents / 4),
    };
  }

  return {
    periodKey,
    totalExpensesCents,
    weeklyAverageCents: Math.round(totalExpensesCents / 4),
    byCategory,
  };
}
