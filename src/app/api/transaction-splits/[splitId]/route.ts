import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { EXPENSE_SPLIT_ERROR_CODES } from "@/lib/expense-splitting/error-codes";
import {
  getSplitBalanceWindow,
  maybeCreateSplitBalanceCheckpoint,
} from "@/lib/expense-splitting/split-balance-checkpoints";

export const dynamic = "force-dynamic";

type RouteContext = { params: { splitId: string } };

export async function GET(_request: Request, { params }: RouteContext) {
  const authResult = await requireUser();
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

export async function DELETE(_request: Request, { params }: RouteContext) {
  const authResult = await requireUser();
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
    select: { id: true, createdByUserId: true, groupId: true, createdAt: true },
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

  const membership = await prisma.splitGroupMember.findFirst({
    where: { userId: user.id, groupId: split.groupId, status: "ACTIVE" },
    select: { role: true },
  });

  const canVoid =
    split.createdByUserId === user.id || membership?.role === "OWNER";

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

  const { latestCheckpointAt } = await getSplitBalanceWindow(
    prisma,
    split.groupId
  );
  const isHistoricalSplit =
    latestCheckpointAt !== null && split.createdAt <= latestCheckpointAt;
  if (isHistoricalSplit) {
    return NextResponse.json(
      {
        success: false,
        error: "Não é possível desfazer um item já acertado.",
        code: EXPENSE_SPLIT_ERROR_CODES.forbidden,
      },
      { status: 409 }
    );
  }

  const updated = await prisma.transactionSplit.update({
    where: { id: split.id },
    data: { voidedAt: new Date() },
  });

  try {
    await maybeCreateSplitBalanceCheckpoint({
      db: prisma,
      groupId: split.groupId,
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
  }

  return NextResponse.json({ success: true, data: updated });
}
