import * as Sentry from "@sentry/nextjs";
import { ConsentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCustomMonthPeriods } from "@/lib/transactions/date-utils";
import {
  CREDIT_CARD_SUMMARY_SENTRY_TAGS,
  getCreditCardSummary,
} from "@/lib/serializers/credit-card-summary";
import { ITAU_COMPE_CODE } from "@/lib/bank-helper";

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
  currentPeriod?: {
    start: Date;
    end: Date;
    label: string;
    key: string;
  };
}

function getCurrentPeriodTotals(
  transactions: Array<{
    creditDebitType: string;
    amount: number;
    brazilianAmount: number | null;
    splitSettlement: { id: string } | null;
  }>
) {
  return transactions.reduce(
    (totals, transaction) => {
      const normalizedAmount = Math.abs(
        transaction.brazilianAmount ?? transaction.amount
      );

      if (transaction.creditDebitType === "CREDITO") {
        totals.income += normalizedAmount;
        return totals;
      }

      if (
        transaction.creditDebitType === "DEBITO" &&
        transaction.splitSettlement === null
      ) {
        totals.expenses += normalizedAmount;
      }

      return totals;
    },
    {
      income: 0,
      expenses: 0,
    }
  );
}

async function getHomeCreditCardTotals(userId: string) {
  const creditCards = await prisma.creditCard.findMany({
    where: {
      userId,
      consent: { status: ConsentStatus.AUTHORISED },
    },
    orderBy: { createdAt: "desc" },
    select: {
      paymentMethod: {
        select: {
          identificationNumber: true,
        },
      },
      bills: {
        orderBy: {
          dueDate: "desc",
        },
        take: 1,
        select: {
          id: true,
          billId: true,
          dueDate: true,
          billTotalAmount: true,
          billTotalAmountCurrency: true,
          billMinimumAmount: true,
          billMinimumAmountCurrency: true,
          isInstalment: true,
        },
      },
      limits: {
        select: {
          id: true,
          identificationNumber: true,
          creditLineLimitType: true,
          consolidationType: true,
          lineName: true,
          lineNameAdditionalInfo: true,
          isLimitFlexible: true,
          limitAmount: true,
          limitAmountCurrency: true,
          limitAmountReason: true,
          usedAmount: true,
          usedAmountCurrency: true,
          availableAmount: true,
          availableAmountCurrency: true,
          customizedLimitAmount: true,
          customizedLimitAmountCurrency: true,
        },
      },
    },
  });

  let cardsWithMultipleLimitGroups = 0;

  const totals = creditCards.reduce(
    (accumulator, creditCard) => {
      const summary = getCreditCardSummary(creditCard);

      if (summary.logicalLimitGroupCount > 1) {
        cardsWithMultipleLimitGroups += 1;
      }

      accumulator.totalBill += summary.selectedBill?.billTotalAmount ?? 0;
      accumulator.totalLimit += summary.normalizedLimit?.limitAmount ?? 0;

      return accumulator;
    },
    { totalBill: 0, totalLimit: 0 }
  );

  if (cardsWithMultipleLimitGroups > 0) {
    Sentry.captureMessage(
      "Credit card summary normalization retained multiple logical limit groups",
      {
        level: "info",
        tags: {
          ...CREDIT_CARD_SUMMARY_SENTRY_TAGS,
          calculation: "limit-group-count",
        },
        extra: {
          cardsWithMultipleLimitGroups,
          totalCreditCards: creditCards.length,
        },
      }
    );
  }

  return totals;
}

export async function getHomeFinancialSummary({
  userId,
  monthStartDay,
  currentPeriod: providedCurrentPeriod,
}: GetHomeFinancialSummaryParams): Promise<HomeFinancialSummary> {
  const currentPeriod =
    providedCurrentPeriod ?? getCustomMonthPeriods(1, monthStartDay).at(-1);

  if (!currentPeriod) {
    throw new Error("Current financial period could not be resolved");
  }

  const [accountAccesses, currentPeriodTransactions, creditCardTotals] =
    await Promise.all([
      prisma.userAccountAccess.findMany({
        where: {
          userId,
          consent: { status: ConsentStatus.AUTHORISED },
        },
        select: {
          account: {
            select: {
              compeCode: true,
              availableAmount: true,
              automaticallyInvestedAmount: true,
            },
          },
        },
      }),
      prisma.unifiedTransactions.findMany({
        where: {
          userId,
          creditDebitType: {
            in: ["CREDITO", "DEBITO"],
          },
          isBillPayment: false,
          isInvestment: false,
          OR: [{ sameHolder: false }, { category: { not: null } }],
          transactionDate: {
            gte: currentPeriod.start,
            lte: currentPeriod.end,
          },
        },
        select: {
          creditDebitType: true,
          amount: true,
          brazilianAmount: true,
          splitSettlement: {
            select: {
              id: true,
            },
          },
        },
      }),
      getHomeCreditCardTotals(userId),
    ]);

  const totalBalance = accountAccesses.reduce((sum, access) => {
    const isExclusiveInvestment =
      access.account.compeCode === ITAU_COMPE_CODE &&
      access.account.automaticallyInvestedAmount !==
        access.account.availableAmount;
    const accountTotal = isExclusiveInvestment
      ? Number(
          (
            access.account.availableAmount +
            access.account.automaticallyInvestedAmount
          ).toFixed(2)
        )
      : access.account.availableAmount;
    return sum + accountTotal;
  }, 0);
  const currentPeriodTotals = getCurrentPeriodTotals(currentPeriodTransactions);

  return {
    totalBalance,
    income: {
      currentPeriodTotal: currentPeriodTotals.income,
    },
    expenses: {
      currentPeriodTotal: currentPeriodTotals.expenses,
    },
    creditCards: creditCardTotals,
    period: {
      start: currentPeriod.start.toISOString(),
      end: currentPeriod.end.toISOString(),
      label: currentPeriod.label,
    },
  };
}
