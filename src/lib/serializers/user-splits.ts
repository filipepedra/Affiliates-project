import { Prisma } from "@prisma/client";
import { normalizeCategoryForDisplay } from "@/lib/categories/category-display";

export type DbUserSplit = Prisma.TransactionSplitGetPayload<{
  include: {
    group: { select: { id: true; name: true; icon: true } };
    participants: {
      include: {
        user: { select: { id: true; name: true; email: true } };
      };
    };
    unifiedTransaction: {
      select: {
        id: true;
        userId: true;
        transactionName: true;
        amount: true;
        brazilianAmount: true;
        currency: true;
        transactionDateTime: true;
        transactionDate: true;
        creditDebitType: true;
        category: true;
      };
    };
  };
}>;

type TransformDbSplitsOptions = {
  userId: string;
  logPrefix: string;
};

export function transformDbSplits(
  splits: DbUserSplit[],
  { userId, logPrefix }: TransformDbSplitsOptions
) {
  return splits.flatMap(split => {
    if (
      split.unifiedTransaction.creditDebitType !== "DEBITO" &&
      split.unifiedTransaction.creditDebitType !== "CREDITO"
    ) {
      console.warn(`${logPrefix} Skipping split with unsupported transaction`, {
        splitId: split.id,
        unifiedTransactionId: split.unifiedTransaction.id,
        creditDebitType: split.unifiedTransaction.creditDebitType,
      });
      return [];
    }

    const rawAmount =
      split.unifiedTransaction.brazilianAmount ??
      split.unifiedTransaction.amount;

    if (!Number.isFinite(rawAmount)) {
      console.warn(`${logPrefix} Skipping split with invalid amount`, {
        splitId: split.id,
        unifiedTransactionId: split.unifiedTransaction.id,
        amount: rawAmount,
      });
      return [];
    }

    const totalAmountCents = Math.round(Math.abs(rawAmount) * 100);
    const userParticipant = split.participants.find(p => p.userId === userId);
    const paidByCurrentUser = split.unifiedTransaction.userId === userId;

    return [
      {
        id: split.id,
        groupId: split.groupId,
        groupName: split.group.name,
        groupIcon: split.group.icon,
        unifiedTransactionId: split.unifiedTransaction.id,
        transactionName: split.unifiedTransaction.transactionName,
        transactionDateTime: split.unifiedTransaction.transactionDateTime,
        transactionDate: split.unifiedTransaction.transactionDate,
        category: normalizeCategoryForDisplay(
          split.unifiedTransaction.category
        ),
        creditDebitType: split.unifiedTransaction.creditDebitType,
        totalAmountCents,
        userShareAmountCents: userParticipant?.shareAmountCents ?? 0,
        userShareBps: userParticipant?.shareBps ?? 0,
        paidByCurrentUser,
        paidByUserId: split.unifiedTransaction.userId,
        participants: split.participants.map(p => ({
          userId: p.userId,
          userName: p.user.name,
          shareBps: p.shareBps,
          shareAmountCents: p.shareAmountCents,
        })),
      },
    ];
  });
}
