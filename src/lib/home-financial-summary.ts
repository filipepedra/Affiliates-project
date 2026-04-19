import { ConsentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSerializedCreditCardsForUser } from "@/lib/credit-cards";
import { fetchUnifiedTransactions } from "@/lib/unified-transactions";
import { getCustomMonthPeriods } from "@/lib/transactions/date-utils";

export interface HomeFinancialSummary {
  totalBalance: number;
  income: {
    currentPeriodTotal: number;
  };
  expenses: {
    currentPeriodTotal: number;
  };
  creditCards: {
    totalBill: number;
    totalLimit: number;
  };
  period: {
    start: string;
    end: string;
    label: string;
  };
}

interface GetHomeFinancialSummaryParams {
  userId: string;
  monthStartDay: number;
}

export async function getHomeFinancialSummary({
  userId,
  monthStartDay,
}: GetHomeFinancialSummaryParams): Promise<HomeFinancialSummary> {
  const currentPeriod = getCustomMonthPeriods(1, monthStartDay).at(-1);

  if (!currentPeriod) {
    throw new Error("Current financial period could not be resolved");
  }

  const [accountAccesses, creditCards, incomeSummary, expensesSummary] =
    await Promise.all([
      prisma.userAccountAccess.findMany({
        where: {
          userId,
          consent: { status: ConsentStatus.AUTHORISED },
        },
        select: {
          account: {
            select: {
              availableAmount: true,
            },
          },
        },
      }),
      getSerializedCreditCardsForUser(userId),
      fetchUnifiedTransactions({
        userId,
        creditDebitType: "CREDITO",
        view: "summary",
      }),
      fetchUnifiedTransactions({
        userId,
        creditDebitType: "DEBITO",
        view: "summary",
        excludeRegisteredSettlements: true,
      }),
    ]);

  if (incomeSummary.view !== "summary" || expensesSummary.view !== "summary") {
    throw new Error("Unexpected unified transactions response for home summary");
  }

  const totalBalance = accountAccesses.reduce(
    (sum, access) => sum + access.account.availableAmount,
    0
  );

  const creditCardTotals = creditCards.reduce(
    (totals, creditCard) => ({
      totalBill: totals.totalBill + (creditCard.selectedBill?.billTotalAmount ?? 0),
      totalLimit:
        totals.totalLimit + (creditCard.normalizedLimit?.limitAmount ?? 0),
    }),
    { totalBill: 0, totalLimit: 0 }
  );

  return {
    totalBalance,
    income: {
      currentPeriodTotal: incomeSummary.data.monthlyTotals.at(-1)?.total ?? 0,
    },
    expenses: {
      currentPeriodTotal:
        expensesSummary.data.monthlyTotals.at(-1)?.total ?? 0,
    },
    creditCards: creditCardTotals,
    period: {
      start: currentPeriod.start.toISOString(),
      end: currentPeriod.end.toISOString(),
      label: currentPeriod.label,
    },
  };
}
