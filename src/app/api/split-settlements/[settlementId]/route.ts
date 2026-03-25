import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { serializeSplitSettlement } from "@/lib/serializers/split-settlement";
import { EXPENSE_SPLIT_ERROR_CODES } from "@/lib/expense-splitting/error-codes";
import {
  getSplitBalanceWindow,
  maybeCreateSplitBalanceCheckpoint,
} from "@/lib/expense-splitting/split-balance-checkpoints";

export const dynamic = "force-dynamic";

type RouteContext = { params: { settlementId: string } };

export async function DELETE(_request: Request, { params }: RouteContext) {
  const authResult = await requireUser();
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

  const membership = await prisma.splitGroupMember.findFirst({
    where: { userId: user.id, groupId: settlement.groupId, status: "ACTIVE" },
    select: { role: true },
  });

  const canDelete =
    settlement.createdByUserId === user.id || membership?.role === "OWNER";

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

  const { latestCheckpointAt } = await getSplitBalanceWindow(
    prisma,
    settlement.groupId
  );
  const isHistoricalSettlement =
    latestCheckpointAt !== null && settlement.createdAt <= latestCheckpointAt;
  if (isHistoricalSettlement) {
    return NextResponse.json(
      {
        success: false,
        error: "Não é possível remover um pagamento já acertado.",
        code: EXPENSE_SPLIT_ERROR_CODES.forbidden,
      },
      { status: 409 }
    );
  }

  const deletedSettlement = await prisma.splitSettlement.delete({
    where: { id: settlement.id },
  });

  try {
    await maybeCreateSplitBalanceCheckpoint({
      db: prisma,
      groupId: settlement.groupId,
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
  }

  return NextResponse.json({
    success: true,
    data: serializeSplitSettlement({
      settlement: deletedSettlement,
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
}
