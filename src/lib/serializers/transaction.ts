import { z } from "zod";
import {
  TransactionCreditDebitType,
  TransactionPersonType,
} from "@prisma/client";

export const TransactionSchema = z
  .object({
    transactionId: z.string(),
    completedAuthorisedPaymentType: z.string(),
    creditDebitType: z.nativeEnum(TransactionCreditDebitType),
    transactionName: z.string(),
    type: z.string(),
    transactionDateTime: z.union([z.string(), z.date()]),
    partieCnpjCpf: z.string().nullable().optional(),
    partiePersonType: z.nativeEnum(TransactionPersonType).nullable().optional(),
    partieCompeCode: z.string().nullable().optional(),
    partieBranchCode: z.string().nullable().optional(),
    partieNumber: z.string().nullable().optional(),
    partieCheckDigit: z.string().nullable().optional(),
    id: z.string().optional(),
    amount: z.number().optional(),
    currency: z.string().optional(),
    brazilianAmount: z.number().optional(),
    originalAmount: z.number().optional(),
    originalCurrency: z.string().optional(),
    category: z.string().optional(),
    sourceType: z.string().optional(),
    isManual: z.boolean().optional(),
    manualTransactionId: z.string().optional(),
    accountId: z.string().optional(),
    category: z.string().nullable().optional(),
    installment: z
      .object({
        current: z.number(),
        total: z.number().nullable(),
        label: z.string(),
      })
      .nullable()
      .optional(),
    createdAt: z.date().optional(),
    updatedAt: z.date().optional(),
  })
  .transform(transaction => {
    if (
      transaction.amount == null &&
      transaction.brazilianAmount == null &&
      transaction.transactionId
    ) {
      console.warn(
        "[serializeTransaction] Missing amount for transaction",
        transaction.transactionId
      );
    }

    const originalCurrency = transaction.currency || "BRL";
    const baseAmount = transaction.amount || 0;
    const hasConverted = typeof transaction.brazilianAmount === "number";
    const convertedAmount = hasConverted
      ? transaction.brazilianAmount
      : baseAmount;
    const resolvedCurrency = hasConverted ? "BRL" : originalCurrency;

    return {
      id: transaction.transactionId,
      accountId: transaction.accountId,
      name: transaction.transactionName,
      type: transaction.type,
      paymentType: transaction.completedAuthorisedPaymentType,
      amount: convertedAmount,
      currency: resolvedCurrency,
      brazilianAmount: hasConverted ? convertedAmount : undefined,
      originalAmount: hasConverted ? baseAmount : undefined,
      originalCurrency: hasConverted ? originalCurrency : undefined,
      category: transaction.category,
      sourceType: transaction.sourceType,
      isManual: transaction.isManual,
      manualTransactionId: transaction.manualTransactionId,
      category: transaction.category,
      installment: transaction.installment,
      creditDebitType: transaction.creditDebitType,
      dateTime: transaction.transactionDateTime,
      counterparty: transaction.partieCnpjCpf
        ? {
            document: {
              type:
                transaction.partiePersonType === "PESSOA_NATURAL"
                  ? "CPF"
                  : "CNPJ",
              number: transaction.partieCnpjCpf,
            },
            account: {
              bankCode: transaction.partieCompeCode,
              branchCode: transaction.partieBranchCode,
              number: transaction.partieNumber,
              checkDigit: transaction.partieCheckDigit,
            },
          }
        : undefined,
    };
  });

export type SerializedTransaction = z.infer<typeof TransactionSchema>;

export const serializeTransaction = (
  transaction: z.input<typeof TransactionSchema>
): SerializedTransaction => {
  return TransactionSchema.parse(transaction);
};
