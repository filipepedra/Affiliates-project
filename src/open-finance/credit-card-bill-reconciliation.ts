import { prisma } from "@/lib/prisma";

export type CreditCardBillReconciliationCard = {
  creditCardAccountId: string;
  userId: string;
  billIds: string[];
};

export type BillIdCandidate = {
  transactionId: string;
  billId: string;
};

export type BillIdReconciliationResult = {
  billIdUpdated: number;
  billIdPlaceholderUpdated: number;
};

export async function reconcileCreditCardBillIds(
  card: CreditCardBillReconciliationCard,
  candidates: BillIdCandidate[]
): Promise<BillIdReconciliationResult> {
  if (candidates.length === 0) {
    return { billIdUpdated: 0, billIdPlaceholderUpdated: 0 };
  }

  const billIdsByTransaction = new Map<string, string>();
  for (const candidate of candidates) {
    if (!candidate.billId) {
      continue;
    }
    billIdsByTransaction.set(candidate.transactionId, candidate.billId);
  }

  if (billIdsByTransaction.size === 0) {
    return { billIdUpdated: 0, billIdPlaceholderUpdated: 0 };
  }

  const existingBillIds = new Set(card.billIds);
  let billIdUpdated = 0;
  let billIdPlaceholderUpdated = 0;

  const updates: Promise<void>[] = [];
  billIdsByTransaction.forEach((billId, transactionId) => {
    updates.push(
      (async () => {
        if (existingBillIds.has(billId)) {
          const result = await prisma.creditCardTransaction.updateMany({
            where: {
              transactionId,
              creditCardAccountId: card.creditCardAccountId,
              userId: card.userId,
              billId: null,
            },
            data: {
              billId,
            },
          });
          billIdUpdated += result.count;
        }

        const placeholderResult = await prisma.creditCardTransaction.updateMany(
          {
            where: {
              transactionId,
              creditCardAccountId: card.creditCardAccountId,
              userId: card.userId,
              billIdPlaceholder: null,
            },
            data: {
              billIdPlaceholder: billId,
            },
          }
        );
        billIdPlaceholderUpdated += placeholderResult.count;
      })()
    );
  });

  await Promise.all(updates);

  return { billIdUpdated, billIdPlaceholderUpdated };
}
