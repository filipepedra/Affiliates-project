import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { serializeSplitSettlement } from "@/lib/serializers/split-settlement";
import { EXPENSE_SPLIT_ERROR_CODES } from "@/lib/expense-splitting/error-codes";
import {
  getSplitBalanceWindow,
  maybeCreateSplitBalanceCheckpoint,
  rollbackSplitBalanceCheckpointsAfter,
} from "@/lib/expense-splitting/split-balance-checkpoints";

export const dynamic = "force-dynamic";

type RouteContext = { params: { settlementId: string } };

export async function DELETE(request: Request, { params }: RouteContext) {
  const authResult = await requireUser({ request });
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;
  const { settlementId } = params;

  const settlement = await prisma.splitSettlement.findFirst({
    where: {
      id: settlementId,
      group: {
        members: { some: { userId: user.id, status: "ACTIVE" } },
      },
    },
    include: {
      group: {
        select: {
          members: {
            where: { userId: user.id, status: "ACTIVE" },
            select: { role: true },
            take: 1,
          },
        },
      },
      payer: { select: { name: true } },
      recipient: { select: { name: true } },
      unifiedTransaction: {
        select: {
          transactionName: true,
          amount: true,
          brazilianAmount: true,
          transactionDateTime: true,
        },
      },
    },
  });

  if (!settlement) {
    return NextResponse.json(
      {
        success: false,
        error: "Pagamento não encontrado",
        code: EXPENSE_SPLIT_ERROR_CODES.settlementNotFound,
      },
      { status: 404 }
    );
  }

  const canDelete =
    settlement.createdByUserId === user.id ||
    settlement.group.members[0]?.role === "OWNER";

  if (!canDelete) {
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
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${settlement.groupId}))`;

      const splitBalanceWindow = await getSplitBalanceWindow(
        tx,
        settlement.groupId
      );
      const shouldRollbackLatestCheckpoints =
        Boolean(splitBalanceWindow.latestCheckpointAt) &&
        settlement.unifiedTransaction.transactionDateTime <=
          splitBalanceWindow.latestCheckpointAt!;

      let rollbackResult: {
        removedCheckpointsCount: number;
        reopenedBalanceWindow: boolean;
        groupIdHash: string;
      } | null = null;

      if (shouldRollbackLatestCheckpoints) {
        rollbackResult = await rollbackSplitBalanceCheckpointsAfter({
          db: tx,
          groupId: settlement.groupId,
          transactionTimestamp:
            settlement.unifiedTransaction.transactionDateTime,
          skipAdvisoryLock: true,
        });
      }

      const deleted = await tx.splitSettlement.delete({
        where: { id: settlement.id },
      });

      await maybeCreateSplitBalanceCheckpoint({
        db: tx,
        groupId: settlement.groupId,
        skipAdvisoryLock: true,
      });

      return { deleted, rollbackResult };
    });

    if (transactionResult.rollbackResult) {
      console.info("[split-settlements] checkpoint rollback applied", {
        routeAction: "delete",
        groupIdHash: transactionResult.rollbackResult.groupIdHash,
        removedCheckpointsCount:
          transactionResult.rollbackResult.removedCheckpointsCount,
      });
    }

    return NextResponse.json({
      success: true,
      data: serializeSplitSettlement({
        settlement: transactionResult.deleted,
        currentUserId: user.id,
        payerName: settlement.payer.name,
        recipientName: settlement.recipient.name,
        transactionName: settlement.unifiedTransaction.transactionName,
        transactionAmount:
          settlement.unifiedTransaction.brazilianAmount ??
          settlement.unifiedTransaction.amount,
        transactionDateTime: settlement.unifiedTransaction.transactionDateTime,
      }),
    });
  } catch (checkpointError) {
    Sentry.captureException(checkpointError, {
      tags: {
        action: "split_settlements_checkpoint_recompute",
        route: "split-settlements.delete",
        phase: "after_delete",
      },
      extra: {
        groupId: settlement.groupId,
      },
    });

    console.error("[split-settlements][checkpoint] recompute failed", {
      groupId: settlement.groupId,
      routeAction: "delete",
      phase: "after_delete",
    });
    return NextResponse.json(
      {
        success: false,
        error: "Não foi possível remover pagamento do grupo.",
      },
      { status: 500 }
    );
  }
}
