import type { Prisma, PrismaClient } from "@prisma/client";
import { createHash } from "crypto";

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

function hashGroupId(groupId: string) {
  return createHash("sha256").update(groupId).digest("hex").slice(0, 16);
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
  }>,
  settlements: Array<{
    payerUserId: string;
    recipientUserId: string;
    amountCents: number;
  }>
) {
  const netByPair = new Map<string, number>();

  const addDebt = (
    fromUserId: string,
    toUserId: string,
    amountCents: number
  ) => {
    if (amountCents === 0 || fromUserId === toUserId) {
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

  settlements.forEach(settlement => {
    const amountCents = settlement.amountCents ?? 0;
    if (
      amountCents <= 0 ||
      settlement.payerUserId === settlement.recipientUserId
    ) {
      return;
    }

    // A settlement reduces debt from payer -> recipient.
    addDebt(settlement.payerUserId, settlement.recipientUserId, -amountCents);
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
  skipAdvisoryLock = false,
  activeWindowCreatedAfter,
}: {
  db: DbClient;
  groupId: string;
  skipAdvisoryLock?: boolean;
  activeWindowCreatedAfter?: Date | null;
}): Promise<{ created: boolean; createdAt?: Date }> {
  const createCheckpointWithinTransaction = async (
    tx: DbClient
  ): Promise<{ created: boolean; createdAt?: Date }> => {
    const resolvedActiveWindowCreatedAfter =
      activeWindowCreatedAfter === undefined
        ? (await getSplitBalanceWindow(tx, groupId)).activeWindowCreatedAfter
        : activeWindowCreatedAfter;

    const windowWhere = {
      groupId,
      voidedAt: null,
      ...(resolvedActiveWindowCreatedAfter
        ? { createdAt: { gt: resolvedActiveWindowCreatedAfter } }
        : {}),
    };

    const windowSplits = await tx.transactionSplit.findMany({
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
    });

    const windowSettlements = await tx.splitSettlement.findMany({
      where: {
        groupId,
        ...(resolvedActiveWindowCreatedAfter
          ? { createdAt: { gt: resolvedActiveWindowCreatedAfter } }
          : {}),
      },
      select: {
        payerUserId: true,
        recipientUserId: true,
        amountCents: true,
      },
    });

    if (windowSplits.length === 0 && windowSettlements.length === 0) {
      return { created: false };
    }

    // Group-level outstanding debt check.
    if (hasAnyOutstandingBalance(windowSplits, windowSettlements)) {
      return { created: false };
    }

    const createdCheckpoint = await tx.splitBalanceCheckpoint.create({
      data: {
        groupId,
      },
      select: {
        createdAt: true,
      },
    });

    return { created: true, createdAt: createdCheckpoint.createdAt };
  };

  if (!skipAdvisoryLock && "$transaction" in db) {
    return db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${groupId}))`;
      return createCheckpointWithinTransaction(tx);
    });
  }

  return createCheckpointWithinTransaction(db);
}

export async function rollbackSplitBalanceCheckpointsAfter({
  db,
  groupId,
  transactionTimestamp,
  skipAdvisoryLock = false,
}: {
  db: DbClient;
  groupId: string;
  transactionTimestamp: Date;
  skipAdvisoryLock?: boolean;
}): Promise<{
  removedCheckpointsCount: number;
  reopenedBalanceWindow: boolean;
  groupIdHash: string;
}> {
  const rollbackWithinTransaction = async (tx: DbClient) => {
    const removed = await tx.splitBalanceCheckpoint.deleteMany({
      where: {
        groupId,
        createdAt: { gt: transactionTimestamp },
      },
    });

    return {
      removedCheckpointsCount: removed.count,
      reopenedBalanceWindow: removed.count > 0,
      groupIdHash: hashGroupId(groupId),
    };
  };

  if (!skipAdvisoryLock && "$transaction" in db) {
    return db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${groupId}))`;
      return rollbackWithinTransaction(tx);
    });
  }

  return rollbackWithinTransaction(db);
}
