import { prisma } from "@/lib/prisma";

export type CreditCardBillReconciliationCard = {
  id?: string;
  creditCardAccountId: string;
  userId: string;
  billIds: string[];
};

export type BillIdCandidate = {
  transactionId: string;
  billId?: string | null;
};

export type BillIdReconciliationResult = {
  billIdUpdated: number;
  billIdPlaceholderUpdated: number;
};

export type CreditCardBillIdMap = Map<string, string>;

export type ReconcileCreditCardBillIdsOptions = {
  creditCardBillIdByExternalBillId?: CreditCardBillIdMap;
};

const RECONCILIATION_TRANSACTION_BATCH_SIZE = 500;

export async function reconcileCreditCardBillIds(
  card: CreditCardBillReconciliationCard,
  candidates: BillIdCandidate[],
  options: ReconcileCreditCardBillIdsOptions = {}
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

  const creditCardBillIdByExternalBillId =
    options.creditCardBillIdByExternalBillId ??
    new Map(
      (
        await prisma.creditCardBill.findMany({
          where: {
            ...(card.id
              ? { creditCardId: card.id }
              : {
                  creditCard: {
                    creditCardAccountId: card.creditCardAccountId,
                    userId: card.userId,
                  },
                }),
            billId: { in: Array.from(new Set(card.billIds)) },
          },
          select: { id: true, billId: true },
        })
      ).map(bill => [bill.billId, bill.id])
    );
  const existingBillIds = new Set(creditCardBillIdByExternalBillId.keys());
  let billIdUpdated = 0;
  let billIdPlaceholderUpdated = 0;

  const transactionIdsByBillId = new Map<string, string[]>();
  billIdsByTransaction.forEach((billId, transactionId) => {
    const groupedTransactionIds = transactionIdsByBillId.get(billId) ?? [];
    groupedTransactionIds.push(transactionId);
    transactionIdsByBillId.set(billId, groupedTransactionIds);
  });

  try {
    await prisma.$transaction(async tx => {
      const groupedEntries = Array.from(transactionIdsByBillId.entries());
      for (const [billId, transactionIds] of groupedEntries) {
        for (
          let i = 0;
          i < transactionIds.length;
          i += RECONCILIATION_TRANSACTION_BATCH_SIZE
        ) {
          const transactionBatch = transactionIds.slice(
            i,
            i + RECONCILIATION_TRANSACTION_BATCH_SIZE
          );

          if (existingBillIds.has(billId)) {
            const creditCardBillId =
              creditCardBillIdByExternalBillId.get(billId);
            if (!creditCardBillId) {
              continue;
            }
            const result = await tx.creditCardTransaction.updateMany({
              where: {
                transactionId: { in: transactionBatch },
                ...(card.id
                  ? { creditCardId: card.id }
                  : { creditCardAccountId: card.creditCardAccountId }),
                userId: card.userId,
                billId: null,
              },
              data: {
                billId,
                creditCardBillId,
              },
            });
            billIdUpdated += result.count;
          }

          const placeholderResult = await tx.creditCardTransaction.updateMany({
            where: {
              transactionId: { in: transactionBatch },
              ...(card.id
                ? { creditCardId: card.id }
                : { creditCardAccountId: card.creditCardAccountId }),
              userId: card.userId,
              billIdPlaceholder: null,
            },
            data: {
              billIdPlaceholder: billId,
            },
          });
          billIdPlaceholderUpdated += placeholderResult.count;
        }
      }
    });
  } catch (error) {
    console.error(
      `[reconciliation] Failed for card ${card.creditCardAccountId} (user ${card.userId})`,
      { candidateCount: candidates.length },
      error
    );
    throw new Error(
      `Failed to reconcile credit card bill IDs for card ${card.creditCardAccountId}`,
      { cause: error }
    );
  }

  return { billIdUpdated, billIdPlaceholderUpdated };
}
