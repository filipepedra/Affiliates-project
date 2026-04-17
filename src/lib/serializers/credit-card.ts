import { z } from "zod";
import { getBankNameDetails } from "../bank-helper";
import { BaseCreditCardBillSchema } from "./credit-card-bill";
import { BaseCreditCardLimitsSchema } from "./credit-card-limits";
import {
  CreditCardSummaryBillSchema,
  CreditCardSummaryLimitSchema,
  getCreditCardSummary,
} from "./credit-card-summary";

const CreditCardInputSchema = z.object({
  id: z.string(),
  creditCardAccountId: z.string(),
  consentId: z.string(),
  brandName: z.string().nullable(),
  name: z.string(),
  productType: z.string(),
  productAdditionalInfo: z.string().nullable(),
  creditCardNetwork: z.string(),
  networkAdditionalInfo: z.string().nullable(),
  lastTransactionUpdate: z.date().nullable(),
  lastTransactionSync: z.date().nullable(),
  consent: z.object({
    organizationName: z.string().nullable(),
    organizationLogo: z.string().nullable(),
  }),
  paymentMethod: z.array(
    z.object({
      id: z.string(),
      identificationNumber: z.string(),
      isMultipleCreditCard: z.boolean(),
    })
  ),
  bills: z.array(BaseCreditCardBillSchema),
  limits: z.array(BaseCreditCardLimitsSchema),
});

export const CreditCardSchema = z.object({
  id: z.string(),
  consentId: z.string(),
  brandName: z.string(),
  name: z.string(),
  productType: z.string(),
  productAdditionalInfo: z.string().nullable(),
  creditCardNetwork: z.string(),
  networkAdditionalInfo: z.string().nullable(),
  lastTransactionUpdate: z.date().nullable(),
  lastTransactionSync: z.date().nullable(),
  bankName: z.object({
    longName: z.string(),
    shortName: z.string(),
  }),
  organization: z.object({
    name: z.string().nullable(),
    logo: z.string().nullable(),
  }),
  paymentMethods: z.array(
    z.object({
      id: z.string(),
      identificationNumber: z.string(),
      isMultipleCreditCard: z.boolean(),
    })
  ),
  bills: z.array(BaseCreditCardBillSchema),
  limits: z.array(BaseCreditCardLimitsSchema),
  selectedBill: CreditCardSummaryBillSchema.nullable(),
  normalizedLimit: CreditCardSummaryLimitSchema.nullable(),
});

export type SerializedCreditCard = z.infer<typeof CreditCardSchema>;

export const serializeCreditCard = (
  creditCard: z.input<typeof CreditCardInputSchema>,
  summary: ReturnType<typeof getCreditCardSummary> | null = null
): SerializedCreditCard => {
  const parsedCreditCard = CreditCardInputSchema.parse(creditCard);
  const resolvedBrandName =
    parsedCreditCard.brandName ??
    parsedCreditCard.consent.organizationName ??
    "Banco";
  const { selectedBill, normalizedLimit } =
    summary ?? getCreditCardSummary(parsedCreditCard);

  return CreditCardSchema.parse({
    // creditCardAccountId is the external ID
    id: parsedCreditCard.creditCardAccountId,
    consentId: parsedCreditCard.consentId,
    brandName: resolvedBrandName,
    name: parsedCreditCard.name,
    productType: parsedCreditCard.productType,
    productAdditionalInfo: parsedCreditCard.productAdditionalInfo,
    creditCardNetwork: parsedCreditCard.creditCardNetwork,
    networkAdditionalInfo: parsedCreditCard.networkAdditionalInfo,
    lastTransactionUpdate: parsedCreditCard.lastTransactionUpdate,
    lastTransactionSync: parsedCreditCard.lastTransactionSync,
    bankName: getBankNameDetails(
      resolvedBrandName,
      "", // No compeCode for credit cards
      parsedCreditCard.consent.organizationName || undefined
    ),
    organization: {
      name: parsedCreditCard.consent.organizationName,
      logo: parsedCreditCard.consent.organizationLogo,
    },
    paymentMethods: parsedCreditCard.paymentMethod.map(method => ({
      id: method.id,
      identificationNumber: method.identificationNumber,
      isMultipleCreditCard: method.isMultipleCreditCard,
    })),
    bills: parsedCreditCard.bills,
    limits: parsedCreditCard.limits,
    selectedBill,
    normalizedLimit,
  });
};
