import { z } from "zod";
import { getBankNameDetails } from "../bank-helper";

export const CreditCardSchema = z
  .object({
    id: z.string(),
    creditCardAccountId: z.string(),
    consentId: z.string(),
    brandName: z.string(),
    name: z.string(),
    productType: z.string(),
    productAdditionalInfo: z.string().nullable(),
    creditCardNetwork: z.string(),
    networkAdditionalInfo: z.string().nullable(),
    lastTransactionUpdate: z.date().nullable(),
    consent: z.object({
      organizationName: z.string().nullable(),
      organizationLogo: z.string().nullable(),
    }),
    paymentMethod: z.array(
      z.object({
        id: z.string(),
        identificationNumber: z.string(),
        isMultipleCreditCard: z.boolean(),
      }),
    ),
  })
  .transform((creditCard) => ({
    // creditCardAccountId is the external ID
    id: creditCard.creditCardAccountId,
    consentId: creditCard.consentId,
    brandName: creditCard.brandName,
    name: creditCard.name,
    productType: creditCard.productType,
    productAdditionalInfo: creditCard.productAdditionalInfo,
    creditCardNetwork: creditCard.creditCardNetwork,
    networkAdditionalInfo: creditCard.networkAdditionalInfo,
    lastTransactionUpdate: creditCard.lastTransactionUpdate,
    bankName: getBankNameDetails(
      creditCard.brandName,
      "", // No compeCode for credit cards
      creditCard.consent.organizationName || undefined,
    ),
    organization: {
      name: creditCard.consent.organizationName,
      logo: creditCard.consent.organizationLogo,
    },
    paymentMethods: creditCard.paymentMethod.map((method) => ({
      id: method.id,
      identificationNumber: method.identificationNumber,
      isMultipleCreditCard: method.isMultipleCreditCard,
    })),
  }));

export type SerializedCreditCard = z.infer<typeof CreditCardSchema>;

export const serializeCreditCard = (
  creditCard: z.input<typeof CreditCardSchema>,
): SerializedCreditCard => {
  return CreditCardSchema.parse(creditCard);
};
