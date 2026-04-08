import { Prisma, TransactionCreditDebitType } from "@prisma/client";
import { z } from "zod";

export const ManualTransactionSchema = z
  .object({
    id: z.string(),
    creditDebitType: z.nativeEnum(TransactionCreditDebitType),
    amount: z.union([
      z.number(),
      z.instanceof(Prisma.Decimal).transform(value => value.toNumber()),
    ]),
    currency: z.string(),
    transactionDateTime: z.union([z.date(), z.string()]),
    description: z.string(),
    category: z.string(),
    createdAt: z.union([z.date(), z.string()]),
    updatedAt: z.union([z.date(), z.string()]),
  })
  .transform(transaction => ({
    id: transaction.id,
    type:
      transaction.creditDebitType === "DEBITO"
        ? ("expense" as const)
        : ("income" as const),
    amount: transaction.amount,
    currency: transaction.currency,
    dateTime: transaction.transactionDateTime,
    description: transaction.description,
    category: transaction.category,
    createdAt: transaction.createdAt,
    updatedAt: transaction.updatedAt,
  }));

export type SerializedManualTransaction = z.infer<
  typeof ManualTransactionSchema
>;

export const serializeManualTransaction = (
  transaction: z.input<typeof ManualTransactionSchema>
): SerializedManualTransaction => {
  return ManualTransactionSchema.parse(transaction);
};
