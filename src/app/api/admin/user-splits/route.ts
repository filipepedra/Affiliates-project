import { NextRequest, NextResponse } from "next/server";
import { subMonths, startOfDay } from "date-fns";
import { requireAdmin, resolveTargetUser } from "@/lib/admin/utils";
import { prisma } from "@/lib/prisma";
import { transformDbSplits } from "@/lib/serializers/user-splits";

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

  const transformedSplits = transformDbSplits(splits, {
    userId: targetResult.user.id,
    logPrefix: "[admin-user-splits]",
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
