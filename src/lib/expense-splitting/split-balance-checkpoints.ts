import type { Prisma, PrismaClient } from "@prisma/client";
import { createHash } from "crypto";
import {
  buildTransferPlan,
  computeMemberNetPositions,
} from "@/lib/expense-splitting/split-balances";

type DbClient = PrismaClient | Prisma.TransactionClient;

type SplitBalanceWindow = {
  latestCheckpointAt: Date | null;
  activeWindowCreatedAfter: Date | null;
};

function hashGroupId(groupId: string) {
  return createHash("sha256").update(groupId).digest("hex").slice(0, 16);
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

    const transfers = buildTransferPlan({
      netPositions: computeMemberNetPositions({
        splits: windowSplits,
        settlements: windowSettlements,
      }),
      membersById: {},
    });

    if (transfers.length > 0) {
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
