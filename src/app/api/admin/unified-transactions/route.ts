import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, resolveTargetUser } from "@/lib/admin/utils";
import { prisma } from "@/lib/prisma";
import {
  fetchUnifiedTransactions,
  parseUnifiedTransactionsQuery,
  UnifiedTransactionsError,
} from "@/lib/unified-transactions";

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

  const parsedQuery = parseUnifiedTransactionsQuery(searchParams);
  if (!parsedQuery.ok) {
    return NextResponse.json(
      { success: false, error: parsedQuery.error.message },
      { status: parsedQuery.error.status }
    );
  }

  try {
    const {
      creditDebitType,
      category,
      view,
      limit,
      days,
      eligibleOnly,
      includeInstallments,
      groupId,
      excludeRegisteredSettlements,
      excludeInternalGroupTransfers,
    } = parsedQuery.params;

    const shouldValidateGroupMembership =
      view === "transactions" && eligibleOnly && !!groupId;

    if (shouldValidateGroupMembership) {
      const membership = await prisma.splitGroupMember.findFirst({
        where: {
          groupId,
          userId: targetResult.user.id,
          status: "ACTIVE",
        },
        select: { id: true },
      });

      if (!membership) {
        return NextResponse.json(
          { success: false, error: "groupId inválido" },
          { status: 400 }
        );
      }
    }

    const result = await fetchUnifiedTransactions({
      userId: targetResult.user.id,
      creditDebitType,
      category,
      view,
      limit,
      days,
      eligibleOnly,
      includeInstallments,
      groupId,
      excludeRegisteredSettlements,
      excludeInternalGroupTransfers,
    });

    return NextResponse.json({
      success: true,
      data: result.data,
      view: result.view,
    });
  } catch (error) {
    if (error instanceof UnifiedTransactionsError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.status }
      );
    }

    console.error("Error fetching unified transactions (admin):", error);
    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}
