import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { EXPENSE_SPLIT_ERROR_CODES } from "@/lib/expense-splitting/error-codes";
import {
  getSplitBalanceWindow,
  maybeCreateSplitBalanceCheckpoint,
  rollbackSplitBalanceCheckpointsAfter,
} from "@/lib/expense-splitting/split-balance-checkpoints";

export const dynamic = "force-dynamic";

type RouteContext = { params: { splitId: string } };

export async function GET(request: Request, { params }: RouteContext) {
  const authResult = await requireUser({ request });
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;
  const { splitId } = params;

  const split = await prisma.transactionSplit.findFirst({
    where: {
      id: splitId,
      group: {
        members: { some: { userId: user.id, status: "ACTIVE" } },
      },
    },
    include: {
      group: { select: { id: true, name: true, icon: true } },
      participants: {
        include: { user: { select: { id: true, name: true, email: true } } },
      },
      unifiedTransaction: {
        select: {
          id: true,
          transactionName: true,
          amount: true,
          brazilianAmount: true,
          currency: true,
          transactionDateTime: true,
          creditDebitType: true,
        },
      },
    },
  });

  if (!split) {
    return NextResponse.json(
      {
        success: false,
        error: "Split não encontrado",
        code: EXPENSE_SPLIT_ERROR_CODES.splitNotFound,
      },
      { status: 404 }
    );
  }

  return NextResponse.json({ success: true, data: split });
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const authResult = await requireUser({ request });
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;
  const { splitId } = params;

  const split = await prisma.transactionSplit.findFirst({
    where: {
      id: splitId,
      voidedAt: null,
      group: {
        members: { some: { userId: user.id, status: "ACTIVE" } },
      },
    },
    select: {
      id: true,
      createdByUserId: true,
      groupId: true,
      group: {
        select: {
          members: {
            where: { userId: user.id, status: "ACTIVE" },
            select: { role: true },
            take: 1,
          },
        },
      },
      unifiedTransaction: {
        select: { transactionDateTime: true },
      },
    },
  });

  if (!split) {
    return NextResponse.json(
      {
        success: false,
        error: "Split não encontrado",
        code: EXPENSE_SPLIT_ERROR_CODES.splitNotFound,
      },
      { status: 404 }
    );
  }

  const canVoid =
    split.createdByUserId === user.id ||
    split.group.members[0]?.role === "OWNER";

  if (!canVoid) {
    return NextResponse.json(
      {
        success: false,
        error: "Sem permissão",
        code: EXPENSE_SPLIT_ERROR_CODES.forbidden,
      },
      { status: 403 }
    );
  }

  try {
    const transactionResult = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${split.groupId}))`;

      const splitBalanceWindow = await getSplitBalanceWindow(tx, split.groupId);
      const shouldRollbackLatestCheckpoints =
        Boolean(splitBalanceWindow.latestCheckpointAt) &&
        split.unifiedTransaction.transactionDateTime <=
          splitBalanceWindow.latestCheckpointAt!;

      let rollbackResult: {
        removedCheckpointsCount: number;
        reopenedBalanceWindow: boolean;
        groupIdHash: string;
      } | null = null;

      if (shouldRollbackLatestCheckpoints) {
        rollbackResult = await rollbackSplitBalanceCheckpointsAfter({
          db: tx,
          groupId: split.groupId,
          transactionTimestamp: split.unifiedTransaction.transactionDateTime,
          skipAdvisoryLock: true,
        });
      }

      const updatedSplit = await tx.transactionSplit.update({
        where: { id: split.id },
        data: { voidedAt: new Date() },
        include: {
          group: { select: { id: true, name: true, icon: true } },
          participants: {
            include: {
              user: {
                select: { id: true, name: true, email: true, imageUrl: true },
              },
            },
          },
          unifiedTransaction: {
            select: {
              id: true,
              userId: true,
              transactionName: true,
              amount: true,
              brazilianAmount: true,
              currency: true,
              transactionDateTime: true,
              creditDebitType: true,
            },
          },
        },
      });

      await maybeCreateSplitBalanceCheckpoint({
        db: tx,
        groupId: split.groupId,
        skipAdvisoryLock: true,
      });

      return { updatedSplit, rollbackResult };
    });

    if (transactionResult.rollbackResult) {
      console.info("[transaction-splits] checkpoint rollback applied", {
        routeAction: "delete",
        groupIdHash: transactionResult.rollbackResult.groupIdHash,
        removedCheckpointsCount:
          transactionResult.rollbackResult.removedCheckpointsCount,
      });
    }

    return NextResponse.json({
      success: true,
      data: transactionResult.updatedSplit,
    });
  } catch (checkpointError) {
    Sentry.captureException(checkpointError, {
      tags: {
        action: "transaction_splits_checkpoint_recompute",
        route: "transaction-splits.delete",
        phase: "after_void",
      },
      extra: {
        groupId: split.groupId,
      },
    });

    console.error("[transaction-splits][checkpoint] recompute failed", {
      groupId: split.groupId,
      routeAction: "delete",
      phase: "after_void",
    });
    return NextResponse.json(
      {
        success: false,
        error: "Não foi possível desfazer item do grupo.",
      },
      { status: 500 }
    );
  }
}
