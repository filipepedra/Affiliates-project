import type { Prisma, PrismaClient } from "@prisma/client";
import { buildSplitBalances } from "@/lib/expense-splitting/split-balances";

type DbClient = PrismaClient | Prisma.TransactionClient;

type SplitBalanceWindow = {
  latestCheckpointAt: Date | null;
  activeWindowCreatedAfter: Date | null;
};

function getPairKey(firstUserId: string, secondUserId: string) {
  return firstUserId < secondUserId
    ? `${firstUserId}|${secondUserId}`
    : `${secondUserId}|${firstUserId}`;
}

function hasAnyOutstandingBalance(
  splits: Array<{
    unifiedTransaction: {
      userId: string;
      creditDebitType: string | null;
    };
    participants: Array<{
      userId: string;
      shareAmountCents: number;
    }>;
  }>
) {
  const netByPair = new Map<string, number>();

  const addDebt = (fromUserId: string, toUserId: string, amountCents: number) => {
    if (amountCents <= 0 || fromUserId === toUserId) {
      return;
    }

    const pairKey = getPairKey(fromUserId, toUserId);
    const previous = netByPair.get(pairKey) ?? 0;
    const isPairInNaturalOrder = fromUserId < toUserId;
    const next = previous + (isPairInNaturalOrder ? amountCents : -amountCents);

    if (next === 0) {
      netByPair.delete(pairKey);
      return;
    }

    netByPair.set(pairKey, next);
  };

  splits.forEach(split => {
    const payerId = split.unifiedTransaction.userId;
    const isCredit = split.unifiedTransaction.creditDebitType === "CREDITO";

    split.participants.forEach(participant => {
      const shareAmountCents = participant.shareAmountCents ?? 0;
      if (participant.userId === payerId || shareAmountCents <= 0) {
        return;
      }

      if (isCredit) {
        // Credit split means payer owes participants.
        addDebt(payerId, participant.userId, shareAmountCents);
        return;
      }

      // Debit split means participants owe payer.
      addDebt(participant.userId, payerId, shareAmountCents);
    });
  });

  return netByPair.size > 0;
}

export async function getSplitBalanceWindow(
  db: DbClient,
  groupId: string
): Promise<SplitBalanceWindow> {
  const latestCheckpoint = await db.splitBalanceCheckpoint.findFirst({
    where: { groupId },
    select: { createdAt: true },
    orderBy: { createdAt: "desc" },
  });

  return {
    latestCheckpointAt: latestCheckpoint?.createdAt ?? null,
    activeWindowCreatedAfter: latestCheckpoint?.createdAt ?? null,
  };
}

export async function maybeCreateSplitBalanceCheckpoint({
  db,
  groupId,
}: {
  db: DbClient;
  groupId: string;
}): Promise<{ created: boolean; createdAt?: Date }> {
  const { activeWindowCreatedAfter } = await getSplitBalanceWindow(db, groupId);

  const windowWhere = {
    groupId,
    voidedAt: null,
    ...(activeWindowCreatedAfter
      ? { createdAt: { gt: activeWindowCreatedAfter } }
      : {}),
  };

  const [windowSplits, activeMembers] = await Promise.all([
    db.transactionSplit.findMany({
      where: windowWhere,
      select: {
        unifiedTransaction: {
          select: {
            userId: true,
            creditDebitType: true,
          },
        },
        participants: {
          select: {
            userId: true,
            shareAmountCents: true,
          },
        },
      },
    }),
    db.splitGroupMember.findMany({
      where: {
        groupId,
        status: "ACTIVE",
      },
      select: {
        userId: true,
        user: {
          select: {
            id: true,
            name: true,
            imageUrl: true,
          },
        },
      },
    }),
  ]);

  if (windowSplits.length === 0) {
    return { created: false };
  }

  // Group-level outstanding debt check.
  if (hasAnyOutstandingBalance(windowSplits)) {
    return { created: false };
  }

  // Keep this for debug parity with the existing view=balances contract.
  const membersById = Object.fromEntries(
    activeMembers.map(member => [
      member.userId,
      {
        id: member.user.id,
        name: member.user.name,
        imageUrl: member.user.imageUrl,
      },
    ])
  );

  const sampleCurrentUserId = activeMembers[0]?.userId;
  if (sampleCurrentUserId) {
    buildSplitBalances({
      splits: windowSplits,
      currentUserId: sampleCurrentUserId,
      membersById,
    });
  }

  const createdCheckpoint = await db.splitBalanceCheckpoint.create({
    data: {
      groupId,
    },
    select: {
      createdAt: true,
    },
  });

  return { created: true, createdAt: createdCheckpoint.createdAt };
}
