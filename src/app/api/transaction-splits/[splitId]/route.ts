import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { EXPENSE_SPLIT_ERROR_CODES } from "@/lib/expense-splitting/error-codes";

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
    select: { id: true, createdByUserId: true, groupId: true },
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

  const updated = await prisma.transactionSplit.update({
    where: { id: split.id },
    data: { voidedAt: new Date() },
  });

  return NextResponse.json({ success: true, data: updated });
}
