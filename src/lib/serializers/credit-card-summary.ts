import * as Sentry from "@sentry/nextjs";
import { BaseCreditCardBillSchema } from "./credit-card-bill";
import { BaseCreditCardLimitsSchema } from "./credit-card-limits";

type CreditCardSummaryPaymentMethod = {
  identificationNumber: string;
};

type CreditCardSummaryInput = {
  bills: Array<typeof BaseCreditCardBillSchema._type>;
  limits: Array<typeof BaseCreditCardLimitsSchema._type>;
  paymentMethod: CreditCardSummaryPaymentMethod[];
};

type NormalizedCreditCardLimitSummary = {
  normalizedLimit: typeof BaseCreditCardLimitsSchema._type | null;
  logicalLimitGroupCount: number;
};

const CREDIT_CARD_SUMMARY_SENTRY_TAGS = {
  feature: "credit-card-summary",
  surface: "credit-card-serialization",
} as const;

function buildLogicalLimitKey(limit: typeof BaseCreditCardLimitsSchema._type) {
  return JSON.stringify({
    creditLineLimitType: limit.creditLineLimitType,
    consolidationType: limit.consolidationType,
    lineName: limit.lineName,
    lineNameAdditionalInfo: limit.lineNameAdditionalInfo,
    isLimitFlexible: limit.isLimitFlexible,
    limitAmount: limit.limitAmount,
    limitAmountCurrency: limit.limitAmountCurrency,
    limitAmountReason: limit.limitAmountReason,
    usedAmount: limit.usedAmount,
    usedAmountCurrency: limit.usedAmountCurrency,
    availableAmount: limit.availableAmount,
    availableAmountCurrency: limit.availableAmountCurrency,
    customizedLimitAmount: limit.customizedLimitAmount,
    customizedLimitAmountCurrency: limit.customizedLimitAmountCurrency,
  });
}

export function selectCreditCardBill(
  bills: Array<typeof BaseCreditCardBillSchema._type>
) {
  try {
    if (bills.length === 0) {
      return null;
    }

    return bills.reduce((selectedBill, currentBill) =>
      currentBill.dueDate > selectedBill.dueDate ? currentBill : selectedBill
    );
  } catch (error) {
    Sentry.captureException(error, {
      tags: {
        ...CREDIT_CARD_SUMMARY_SENTRY_TAGS,
        calculation: "bill",
      },
      extra: {
        billCount: bills.length,
      },
    });

    return null;
  }
}

export function normalizeCreditCardLimit({
  limits,
  paymentMethod,
}: Pick<
  CreditCardSummaryInput,
  "limits" | "paymentMethod"
>): NormalizedCreditCardLimitSummary {
  try {
    if (limits.length === 0 || paymentMethod.length === 0) {
      return {
        normalizedLimit: null,
        logicalLimitGroupCount: 0,
      };
    }

    const activeIdentificationNumbers = new Set(
      paymentMethod.map(method => method.identificationNumber)
    );

    const filteredLimits = limits.filter(limit =>
      activeIdentificationNumbers.has(limit.identificationNumber)
    );

    if (filteredLimits.length === 0) {
      return {
        normalizedLimit: null,
        logicalLimitGroupCount: 0,
      };
    }

    const seenGroups = new Set<string>();
    const deduplicatedLimits: (typeof BaseCreditCardLimitsSchema._type)[] = [];

    filteredLimits.forEach(limit => {
      const logicalLimitKey = buildLogicalLimitKey(limit);

      if (seenGroups.has(logicalLimitKey)) {
        return;
      }

      seenGroups.add(logicalLimitKey);
      deduplicatedLimits.push(limit);
    });

    return {
      normalizedLimit: deduplicatedLimits[0] ?? null,
      logicalLimitGroupCount: deduplicatedLimits.length,
    };
  } catch (error) {
    Sentry.captureException(error, {
      tags: {
        ...CREDIT_CARD_SUMMARY_SENTRY_TAGS,
        calculation: "limit",
      },
      extra: {
        limitCount: limits.length,
        paymentMethodCount: paymentMethod.length,
      },
    });

    return {
      normalizedLimit: null,
      logicalLimitGroupCount: 0,
    };
  }
}

export function getCreditCardSummary(creditCard: CreditCardSummaryInput) {
  const selectedBill = selectCreditCardBill(creditCard.bills);
  const { normalizedLimit, logicalLimitGroupCount } =
    normalizeCreditCardLimit(creditCard);

  return {
    selectedBill,
    normalizedLimit,
    logicalLimitGroupCount,
  };
}

export function countCreditCardsWithMultipleLogicalLimitGroups(
  creditCards: CreditCardSummaryInput[]
) {
  return creditCards.reduce((count, creditCard) => {
    return (
      count +
      (getCreditCardSummary(creditCard).logicalLimitGroupCount > 1 ? 1 : 0)
    );
  }, 0);
}
