import { NextRequest, NextResponse } from "next/server";
import { subMonths, startOfDay } from "date-fns";
import { requireAdmin, resolveTargetUser } from "@/lib/admin/utils";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const adminResult = await requireAdmin();
  if ("error" in adminResult) {
    return adminResult.error;
  }

  const { searchParams } = new URL(request.url);
  const targetResult = await resolveTargetUser(searchParams);
  if ("error" in targetResult) {
    return targetResult.error;
  }

  const months = Math.min(
    Math.max(1, parseInt(searchParams.get("months") ?? "6", 10) || 6),
    12
  );

  const startDate = startOfDay(subMonths(new Date(), months));

  const splits = await prisma.transactionSplit.findMany({
    where: {
      voidedAt: null,
      participants: {
        some: { userId: targetResult.user.id },
      },
      group: {
        members: {
          some: { userId: targetResult.user.id, status: "ACTIVE" },
        },
      },
      unifiedTransaction: {
        transactionDateTime: { gte: startDate },
      },
    },
    include: {
      group: { select: { id: true, name: true, icon: true } },
      participants: {
        include: {
          user: { select: { id: true, name: true, email: true } },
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
          transactionDate: true,
          creditDebitType: true,
          category: true,
        },
      },
    },
    orderBy: { unifiedTransaction: { transactionDateTime: "desc" } },
  });

  const transformedSplits = splits.flatMap(split => {
    if (split.unifiedTransaction.creditDebitType !== "DEBITO") {
      console.warn(
        "[admin-user-splits] Skipping split with non-debit transaction",
        {
          splitId: split.id,
          unifiedTransactionId: split.unifiedTransaction.id,
          creditDebitType: split.unifiedTransaction.creditDebitType,
        }
      );
      return [];
    }

    const rawAmount =
      split.unifiedTransaction.brazilianAmount ??
      split.unifiedTransaction.amount;

    if (!Number.isFinite(rawAmount)) {
      console.warn("[admin-user-splits] Skipping split with invalid amount", {
        splitId: split.id,
        unifiedTransactionId: split.unifiedTransaction.id,
        amount: rawAmount,
      });
      return [];
    }

    const totalAmountCents = Math.round(Math.abs(rawAmount) * 100);

    const userParticipant = split.participants.find(
      p => p.userId === targetResult.user.id
    );

    const paidByCurrentUser =
      split.unifiedTransaction.userId === targetResult.user.id;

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
        category: split.unifiedTransaction.category,
        creditDebitType: split.unifiedTransaction.creditDebitType,
        totalAmountCents,
        userShareAmountCents: userParticipant?.shareAmountCents ?? 0,
        userShareBps: userParticipant?.shareBps ?? 0,
        paidByCurrentUser,
        paidByUserId: split.unifiedTransaction.userId,
        participants: split.participants.map(p => ({
          userId: p.userId,
          userName: p.user.name,
          userEmail: p.user.email,
          shareBps: p.shareBps,
          shareAmountCents: p.shareAmountCents,
        })),
      },
    ];
  });

  const byTransactionId: Record<string, (typeof transformedSplits)[0]> = {};
  for (const split of transformedSplits) {
    byTransactionId[split.unifiedTransactionId] = split;
  }

  return NextResponse.json({
    success: true,
    data: {
      splits: transformedSplits,
      byTransactionId,
    },
  });
}
