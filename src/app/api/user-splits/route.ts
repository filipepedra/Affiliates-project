import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { subMonths, startOfDay } from "date-fns";
import { transformDbSplits } from "@/lib/serializers/user-splits";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authResult = await requireUser({ request });
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;
  const { searchParams } = new URL(request.url);

  // Default to 6 months of data
  const months = Math.min(
    Math.max(1, parseInt(searchParams.get("months") ?? "6", 10) || 6),
    12
  );

  const startDate = startOfDay(subMonths(new Date(), months));

  // Fetch all splits where user is a participant (either paid or owes)
  // across all groups they're an active member of
  const splits = await prisma.transactionSplit.findMany({
    where: {
      voidedAt: null,
      participants: {
        some: { userId: user.id },
      },
      group: {
        members: {
          some: { userId: user.id, status: "ACTIVE" },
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
          userId: true, // The user who owns the transaction (who paid)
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

  // Transform data to include helpful derived fields
  const transformedSplits = transformDbSplits(splits, {
    userId: user.id,
    logPrefix: "[user-splits]",
  });

  // Create a map by transactionId for easy lookup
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
