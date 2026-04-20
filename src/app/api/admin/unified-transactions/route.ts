import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, resolveTargetUser } from "@/lib/admin/utils";
import { prisma } from "@/lib/prisma";
import {
  fetchUnifiedTransactions,
  parseUnifiedTransactionsQuery,
  resolveAccessibleCreditCardAccountIds,
  UnifiedTransactionsError,
} from "@/lib/unified-transactions";
import { captureServerException } from "@/lib/telemetry/server-exception";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  let filteringContext: {
    view?: string;
    hasCategoryParam?: boolean;
    creditDebitType?: string;
    sourceType?: string;
    accountIdsCount?: number;
    hasCursor?: boolean;
    isAdminRoute?: boolean;
    groupId?: string;
    limit?: number;
    excludeRegisteredSettlements?: boolean;
    statementMode?: boolean;
    hasCreditCardAccountId?: boolean;
    hasCreditCardAccountIds?: boolean;
    creditCardAccountIdsCount?: number;
  } = {
    isAdminRoute: true,
  };

  const adminResult = await requireAdmin();
  if ("error" in adminResult) {
    return adminResult.error;
  }

  const { searchParams } = new URL(request.url);
  const targetResult = await resolveTargetUser(searchParams);
  if ("error" in targetResult) {
    return targetResult.error;
  }
  const targetUserId = targetResult.user.id;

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
      sourceType,
      accountIds,
      category,
      view,
      limit,
      cursor,
      days,
      eligibleOnly,
      includeInstallments,
      groupId,
      excludeRegisteredSettlements,
      excludeInternalGroupTransfers,
      creditCardAccountId,
      creditCardAccountIds,
      statementMode,
      skipTotalCount,
      knownTotalTransactions,
    } = parsedQuery.params;
    filteringContext = {
      view,
      hasCategoryParam: Boolean(category),
      creditDebitType,
      sourceType,
      accountIdsCount: accountIds?.length ?? 0,
      hasCursor: Boolean(cursor),
      isAdminRoute: true,
      groupId,
      limit,
      excludeRegisteredSettlements,
      statementMode,
      hasCreditCardAccountId: Boolean(creditCardAccountId),
      hasCreditCardAccountIds: (creditCardAccountIds?.length ?? 0) > 0,
      creditCardAccountIdsCount: creditCardAccountIds?.length ?? 0,
    };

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
      userId: targetUserId,
      monthStartDay: targetResult.user.monthStartDay ?? 1,
      verifiedCreditCardAccountIds: statementMode
        ? await resolveAccessibleCreditCardAccountIds(
            targetUserId,
            creditCardAccountIds && creditCardAccountIds.length > 0
              ? creditCardAccountIds
              : creditCardAccountId
                ? [creditCardAccountId]
                : undefined
          )
        : undefined,
      creditDebitType,
      sourceType,
      accountIds,
      category,
      view,
      limit,
      cursor,
      days,
      eligibleOnly,
      includeInstallments,
      groupId,
      excludeRegisteredSettlements,
      excludeInternalGroupTransfers,
      creditCardAccountId,
      creditCardAccountIds,
      statementMode,
      skipTotalCount,
      knownTotalTransactions,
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

    await captureServerException(error, {
      distinctId: targetUserId,
      userId: targetUserId,
      source: "api-route",
      feature: "unified-transactions",
      route: "/api/admin/unified-transactions",
      sentry: {
        tags: {
          action: "unified_transactions_filtering",
          admin_route: "true",
          unified_transactions_statement: filteringContext.statementMode
            ? "true"
            : "false",
        },
        extra: {
          message: error instanceof Error ? error.message : String(error),
          view: filteringContext.view ?? "unknown",
          hasCategoryParam: filteringContext.hasCategoryParam ?? false,
          creditDebitType: filteringContext.creditDebitType ?? null,
          sourceType: filteringContext.sourceType ?? null,
          accountIdsCount: filteringContext.accountIdsCount ?? 0,
          hasCursor: filteringContext.hasCursor ?? false,
          isAdminRoute: filteringContext.isAdminRoute ?? true,
          groupId:
            typeof filteringContext.groupId === "string" &&
            filteringContext.groupId.length > 0
              ? "present"
              : "absent",
          limit: filteringContext.limit,
          excludeRegisteredSettlements:
            filteringContext.excludeRegisteredSettlements ?? false,
          statementMode: filteringContext.statementMode ?? false,
          hasCreditCardAccountId:
            filteringContext.hasCreditCardAccountId ?? false,
          hasCreditCardAccountIds:
            filteringContext.hasCreditCardAccountIds ?? false,
          creditCardAccountIdsCount:
            filteringContext.creditCardAccountIdsCount ?? 0,
          isAdminContext: true,
        },
      },
    });
    console.error("Error fetching unified transactions (admin):", error);
    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}
