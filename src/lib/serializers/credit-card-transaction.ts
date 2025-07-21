import { z } from "zod";
import { CreditCardTransactionCreditDebitType } from "@prisma/client";

const TransactionSchema = z.object({
  id: z.string(),
  transactionId: z.string(),
  identificationNumber: z.string(),
  transactionName: z.string(),
  billIdPlaceholder: z.string().nullable(),
  billId: z.string().nullable(),
  creditDebitType: z.nativeEnum(CreditCardTransactionCreditDebitType),
  transactionType: z.string(),
  transactionalAdditionalInfo: z.string().nullable(),
  paymentType: z.string().nullable(),
  feeType: z.string().nullable(),
  feeTypeAdditionalInfo: z.string().nullable(),
  otherCreditsType: z.string().nullable(),
  otherCreditsAdditionalInfo: z.string().nullable(),
  chargeIdentificator: z.number().nullable(),
  chargeNumber: z.number().nullable(),
  brazilianAmount: z.number(),
  brazilianAmountCurrency: z.string(),
  amount: z.number(),
  currency: z.string(),
  transactionDateTime: z.date(),
  billPostDate: z.date().nullable(),
  payeeMCC: z.number().nullable(),
  creditCardAccountId: z.string(),
  creditCard: z.object({
    consent: z.object({
      organizationName: z.string().nullable(),
      organizationLogo: z.string().nullable(),
    }),
  }),
});

export const transformCreditCardTransaction = (
  transaction: z.input<typeof TransactionSchema>
) => ({
  // transactionId is the external ID
  id: transaction.transactionId,
  creditCardAccountId: transaction.creditCardAccountId,
  identificationNumber: transaction.identificationNumber,
  transactionName: transaction.transactionName,
  billId: transaction.billIdPlaceholder ?? transaction.billId,
  creditDebitType: transaction.creditDebitType,
  transactionType: transaction.transactionType,
  transactionalAdditionalInfo: transaction.transactionalAdditionalInfo,
  paymentType: transaction.paymentType,
  feeType: transaction.feeType,
  feeTypeAdditionalInfo: transaction.feeTypeAdditionalInfo,
  otherCreditsType: transaction.otherCreditsType,
  otherCreditsAdditionalInfo: transaction.otherCreditsAdditionalInfo,
  chargeIdentificator: transaction.chargeIdentificator,
  chargeNumber: transaction.chargeNumber,
  brazilianAmount: {
    amount: transaction.brazilianAmount,
    currency: transaction.brazilianAmountCurrency,
  },
  amount: {
    amount: transaction.amount,
    currency: transaction.currency,
  },
  transactionDateTime: transaction.transactionDateTime,
  billPostDate: transaction.billPostDate,
  payeeMCC: transaction.payeeMCC,
  organization: {
    name: transaction.creditCard.consent.organizationName,
    logo: transaction.creditCard.consent.organizationLogo,
  },
});

export const CreditCardTransactionSchema = TransactionSchema.transform(
  transformCreditCardTransaction
);

export type SerializedCreditCardTransaction = z.infer<
  typeof CreditCardTransactionSchema
>;

export const serializeCreditCardTransaction = (
  transaction: z.input<typeof CreditCardTransactionSchema>
): SerializedCreditCardTransaction => {
  return CreditCardTransactionSchema.parse(transaction);
};
