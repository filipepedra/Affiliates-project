import { z } from "zod";
import type { SplitSettlement } from "@prisma/client";

const splitSettlementSchema = z.object({
  id: z.string(),
  groupId: z.string(),
  unifiedTransactionId: z.string(),
  // Deprecated: keep for backward compatibility while consumers migrate to
  // direction/counterpartyName privacy-safe fields.
  payerUserId: z.string(),
  // Deprecated: keep for backward compatibility while consumers migrate to
  // direction/counterpartyName privacy-safe fields.
  recipientUserId: z.string(),
  direction: z.enum(["OUTGOING", "INCOMING", "UNKNOWN"]),
  counterpartyName: z.string(),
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
  currentUserId: string;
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
  const payerName = input.payerName || "Membro";
  const recipientName = input.recipientName || "Membro";
  const direction =
    input.currentUserId === input.settlement.payerUserId
      ? "OUTGOING"
      : input.currentUserId === input.settlement.recipientUserId
        ? "INCOMING"
        : "UNKNOWN";
  const counterpartyName =
    direction === "OUTGOING"
      ? recipientName
      : direction === "INCOMING"
        ? payerName
        : "Membro";
  const payload = {
    id: input.settlement.id,
    groupId: input.settlement.groupId,
    unifiedTransactionId: input.settlement.unifiedTransactionId,
    payerUserId: input.settlement.payerUserId,
    recipientUserId: input.settlement.recipientUserId,
    direction,
    counterpartyName,
    payerName,
    recipientName,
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
