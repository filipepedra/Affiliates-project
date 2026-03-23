import { z } from "zod";
import type { SplitSettlement } from "@prisma/client";

const splitSettlementSchema = z.object({
  id: z.string(),
  groupId: z.string(),
  unifiedTransactionId: z.string(),
  payerUserId: z.string(),
  recipientUserId: z.string(),
  payerName: z.string(),
  recipientName: z.string(),
  transactionName: z.string(),
  amount: z.number(),
  amountCents: z.number(),
  ignoredAmountCents: z.number(),
  transactionDateTime: z.string(),
  createdAt: z.string(),
});

export type SerializedSplitSettlement = z.infer<typeof splitSettlementSchema>;

export function serializeSplitSettlement(input: {
  settlement: SplitSettlement;
  payerName: string | null;
  recipientName: string | null;
  transactionName: string;
  transactionAmount: number;
  transactionDateTime: Date;
}): SerializedSplitSettlement {
  const transactionAmountCents = Math.max(
    0,
    Math.round(input.transactionAmount * 100 + Number.EPSILON)
  );
  const payload = {
    id: input.settlement.id,
    groupId: input.settlement.groupId,
    unifiedTransactionId: input.settlement.unifiedTransactionId,
    payerUserId: input.settlement.payerUserId,
    recipientUserId: input.settlement.recipientUserId,
    payerName: input.payerName || "Membro",
    recipientName: input.recipientName || "Membro",
    transactionName: input.transactionName,
    amount: input.transactionAmount,
    amountCents: input.settlement.amountCents,
    ignoredAmountCents: Math.max(
      transactionAmountCents - input.settlement.amountCents,
      0
    ),
    transactionDateTime: input.transactionDateTime.toISOString(),
    createdAt: input.settlement.createdAt.toISOString(),
  };

  return splitSettlementSchema.parse(payload);
}
