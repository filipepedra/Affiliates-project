import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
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
  normalizedLimit: SerializedCreditCardSummaryLimit | null;
  logicalLimitGroupCount: number;
};

export const CreditCardSummaryBillSchema = BaseCreditCardBillSchema.pick({
  dueDate: true,
  billTotalAmount: true,
  billTotalAmountCurrency: true,
});

export type SerializedCreditCardSummaryBill = z.infer<
  typeof CreditCardSummaryBillSchema
>;

export const CreditCardSummaryLimitSchema = BaseCreditCardLimitsSchema.pick({
  creditLineLimitType: true,
  consolidationType: true,
  limitAmount: true,
  limitAmountCurrency: true,
});

export type SerializedCreditCardSummaryLimit = z.infer<
  typeof CreditCardSummaryLimitSchema
>;

export const CREDIT_CARD_SUMMARY_SENTRY_TAGS = {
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

function serializeCreditCardSummaryBill(
  bill: typeof BaseCreditCardBillSchema._type
): SerializedCreditCardSummaryBill {
  return CreditCardSummaryBillSchema.parse({
    dueDate: bill.dueDate,
    billTotalAmount: bill.billTotalAmount,
    billTotalAmountCurrency: bill.billTotalAmountCurrency,
  });
}

function serializeCreditCardSummaryLimit(
  limit: typeof BaseCreditCardLimitsSchema._type
): SerializedCreditCardSummaryLimit {
  return CreditCardSummaryLimitSchema.parse({
    creditLineLimitType: limit.creditLineLimitType,
    consolidationType: limit.consolidationType,
    limitAmount: limit.limitAmount,
    limitAmountCurrency: limit.limitAmountCurrency,
  });
}

function getLimitSelectionPriority(
  limit: typeof BaseCreditCardLimitsSchema._type
) {
  const isPrimaryOpenFinanceLimit =
    limit.creditLineLimitType === "CREDITO_A_VISTA" &&
    limit.consolidationType === "CONSOLIDADO";

  if (isPrimaryOpenFinanceLimit) {
    return 2;
  }

  if (limit.consolidationType === "CONSOLIDADO") {
    return 1;
  }

  return 0;
}

function compareCreditCardLimits(
  left: typeof BaseCreditCardLimitsSchema._type,
  right: typeof BaseCreditCardLimitsSchema._type
) {
  const priorityDifference =
    getLimitSelectionPriority(right) - getLimitSelectionPriority(left);

  if (priorityDifference !== 0) {
    return priorityDifference;
  }

  const limitAmountDifference = right.limitAmount - left.limitAmount;

  if (limitAmountDifference !== 0) {
    return limitAmountDifference;
  }

  const lineNameDifference = left.lineName.localeCompare(right.lineName);

  if (lineNameDifference !== 0) {
    return lineNameDifference;
  }

  const lineNameAdditionalInfoDifference = (
    left.lineNameAdditionalInfo ?? ""
  ).localeCompare(right.lineNameAdditionalInfo ?? "");

  if (lineNameAdditionalInfoDifference !== 0) {
    return lineNameAdditionalInfoDifference;
  }

  const identificationNumberDifference =
    left.identificationNumber.localeCompare(right.identificationNumber);

  if (identificationNumberDifference !== 0) {
    return identificationNumberDifference;
  }

  return left.id.localeCompare(right.id);
}

function deduplicateAndSelectCreditCardLimits(
  limits: Array<typeof BaseCreditCardLimitsSchema._type>
): NormalizedCreditCardLimitSummary {
  const seenGroups = new Set<string>();
  const deduplicatedLimits: Array<typeof BaseCreditCardLimitsSchema._type> = [];
  const sortedLimits = [...limits].sort(compareCreditCardLimits);

  sortedLimits.forEach(limit => {
    const logicalLimitKey = buildLogicalLimitKey(limit);

    if (seenGroups.has(logicalLimitKey)) {
      return;
    }

    seenGroups.add(logicalLimitKey);
    deduplicatedLimits.push(limit);
  });

  return {
    normalizedLimit: deduplicatedLimits[0]
      ? serializeCreditCardSummaryLimit(deduplicatedLimits[0])
      : null,
    logicalLimitGroupCount: deduplicatedLimits.length,
  };
}

export function selectCreditCardBill(
  bills: Array<typeof BaseCreditCardBillSchema._type>
) {
  try {
    if (bills.length === 0) {
      return null;
    }

    const selectedBill = bills.reduce((currentSelectedBill, currentBill) =>
      currentBill.dueDate > currentSelectedBill.dueDate
        ? currentBill
        : currentSelectedBill
    );

    return serializeCreditCardSummaryBill(selectedBill);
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
    if (limits.length === 0) {
      return {
        normalizedLimit: null,
        logicalLimitGroupCount: 0,
      };
    }

    if (paymentMethod.length === 0) {
      return deduplicateAndSelectCreditCardLimits(limits);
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

    return deduplicateAndSelectCreditCardLimits(filteredLimits);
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
