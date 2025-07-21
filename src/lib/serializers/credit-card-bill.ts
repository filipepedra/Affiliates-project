import { z } from "zod";
import { CreditCardTransactionSchema } from "./credit-card-transaction";

export const BaseCreditCardBillSchema = z.object({
  id: z.string(),
  billId: z.string(),
  dueDate: z.date(),
  billTotalAmount: z.number(),
  billTotalAmountCurrency: z.string(),
  billMinimumAmount: z.number(),
  billMinimumAmountCurrency: z.string(),
  isInstalment: z.boolean(),
});

export const CreditCardBillSchema = z
  .object({
    ...BaseCreditCardBillSchema.shape,
    creditCard: z.object({
      consent: z.object({
        organizationName: z.string().nullable(),
        organizationLogo: z.string().nullable(),
      }),
    }),
    financeCharges: z.array(
      z.object({
        id: z.string(),
        type: z.string(),
        additionalInfo: z.string().nullable(),
        amount: z.number(),
        currency: z.string(),
      })
    ),
    payments: z.array(
      z.object({
        id: z.string(),
        valueType: z.string(),
        paymentDate: z.date(),
        paymentMode: z.string(),
        amount: z.number(),
        currency: z.string(),
      })
    ),
    transactions: z.array(CreditCardTransactionSchema),
  })
  .transform(bill => ({
    // billId is the external ID
    id: bill.billId,
    dueDate: bill.dueDate,
    totalAmount: {
      amount: bill.billTotalAmount,
      currency: bill.billTotalAmountCurrency,
    },
    minimumAmount: {
      amount: bill.billMinimumAmount,
      currency: bill.billMinimumAmountCurrency,
    },
    isInstalment: bill.isInstalment,
    organization: {
      name: bill.creditCard.consent.organizationName,
      logo: bill.creditCard.consent.organizationLogo,
    },
    financeCharges: bill.financeCharges.map(charge => ({
      id: charge.id,
      type: charge.type,
      additionalInfo: charge.additionalInfo,
      amount: charge.amount,
      currency: charge.currency,
    })),
    payments: bill.payments.map(payment => ({
      id: payment.id,
      valueType: payment.valueType,
      paymentDate: payment.paymentDate,
      paymentMode: payment.paymentMode,
      amount: payment.amount,
      currency: payment.currency,
    })),
    transactions: bill.transactions,
  }));

export type SerializedCreditCardBill = z.infer<typeof CreditCardBillSchema>;

export const serializeCreditCardBill = (
  bill: z.input<typeof CreditCardBillSchema>
): SerializedCreditCardBill => {
  return CreditCardBillSchema.parse(bill);
};
