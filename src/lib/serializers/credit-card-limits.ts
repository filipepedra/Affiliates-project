import { z } from "zod";

export const BaseCreditCardLimitsSchema = z.object({
  id: z.string(),
  creditLineLimitType: z.string(),
  consolidationType: z.string(),
  identificationNumber: z.string(),
  lineName: z.string(),
  lineNameAdditionalInfo: z.string().nullable(),
  isLimitFlexible: z.boolean(),
  limitAmount: z.number(),
  limitAmountCurrency: z.string(),
  limitAmountReason: z.string().nullable(),
  usedAmount: z.number(),
  usedAmountCurrency: z.string(),
  availableAmount: z.number(),
  availableAmountCurrency: z.string(),
  customizedLimitAmount: z.number().nullable(),
  customizedLimitAmountCurrency: z.string().nullable(),
});

export const CreditCardLimitsSchema = z
  .object({
    ...BaseCreditCardLimitsSchema.shape,
    creditCard: z.object({
      consent: z.object({
        organizationName: z.string().nullable(),
        organizationLogo: z.string().nullable(),
      }),
    }),
  })
  .transform(limits => ({
    id: limits.id,
    creditLineLimitType: limits.creditLineLimitType,
    consolidationType: limits.consolidationType,
    identificationNumber: limits.identificationNumber,
    lineName: limits.lineName,
    lineNameAdditionalInfo: limits.lineNameAdditionalInfo,
    isLimitFlexible: limits.isLimitFlexible,
    limitAmount: {
      amount: limits.limitAmount,
      currency: limits.limitAmountCurrency,
      reason: limits.limitAmountReason,
    },
    usedAmount: {
      amount: limits.usedAmount,
      currency: limits.usedAmountCurrency,
    },
    availableAmount: {
      amount: limits.availableAmount,
      currency: limits.availableAmountCurrency,
    },
    customizedLimitAmount: limits.customizedLimitAmount
      ? {
          amount: limits.customizedLimitAmount,
          currency:
            limits.customizedLimitAmountCurrency || limits.limitAmountCurrency,
        }
      : null,
    organization: {
      name: limits.creditCard.consent.organizationName,
      logo: limits.creditCard.consent.organizationLogo,
    },
  }));

export type SerializedCreditCardLimits = z.infer<typeof CreditCardLimitsSchema>;

export const serializeCreditCardLimits = (
  limits: z.input<typeof CreditCardLimitsSchema>
): SerializedCreditCardLimits => {
  return CreditCardLimitsSchema.parse(limits);
};
