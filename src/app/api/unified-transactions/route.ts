import { NextRequest, NextResponse } from "next/server";
import {
  fetchUnifiedTransactions,
  parseUnifiedTransactionsQuery,
  resolveAccessibleCreditCardAccountIds,
  UnifiedTransactionsError,
} from "@/lib/unified-transactions";
import { CategoryNormalizationContractError } from "@/lib/categories/category-display";
import { buildJsonAuthErrorResponse, requireUser } from "@/lib/auth-helpers";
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
  } = {};
  let userId: string | undefined;

  try {
    const authResult = await requireUser({
      request,
      routeGroup: "unified_transactions",
    });
    if ("error" in authResult) {
      return buildJsonAuthErrorResponse(authResult.error, {
        includeSuccessFlag: true,
        unauthorizedMessage: "Usuário não autenticado",
        userNotFoundMessage: "Usuário não encontrado no banco de dados",
        serverErrorMessage: "Erro de autenticação",
      });
    }

    userId = authResult.user.id;

    const { searchParams } = new URL(request.url);
    const parsedQuery = parseUnifiedTransactionsQuery(searchParams);
    if (!parsedQuery.ok) {
      return NextResponse.json(
        { success: false, error: parsedQuery.error.message },
        { status: parsedQuery.error.status }
      );
    }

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
      isAdminRoute: false,
      groupId,
      limit,
      excludeRegisteredSettlements,
      statementMode,
      hasCreditCardAccountId: Boolean(creditCardAccountId),
      hasCreditCardAccountIds: (creditCardAccountIds?.length ?? 0) > 0,
      creditCardAccountIdsCount: creditCardAccountIds?.length ?? 0,
    };

    const result = await fetchUnifiedTransactions({
      userId,
      monthStartDay: authResult.user.monthStartDay ?? 1,
      verifiedCreditCardAccountIds: statementMode
        ? await resolveAccessibleCreditCardAccountIds(
            userId,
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

    if (error instanceof CategoryNormalizationContractError) {
      await captureServerException(error, {
        distinctId: userId,
        userId,
        source: "api-route",
        feature: "unified-transactions",
        route: "/api/unified-transactions",
        sentry: {
          tags: {
            category_normalization_contract: "true",
          },
          extra: {
            view: filteringContext.view ?? "unknown",
            hasCategoryParam: filteringContext.hasCategoryParam ?? false,
            creditDebitType: filteringContext.creditDebitType ?? null,
            sourceType: filteringContext.sourceType ?? null,
            accountIdsCount: filteringContext.accountIdsCount ?? 0,
            hasCursor: filteringContext.hasCursor ?? false,
            isAdminRoute: filteringContext.isAdminRoute ?? false,
            groupId:
              typeof filteringContext.groupId === "string" &&
              filteringContext.groupId.length > 0
                ? "present"
                : "absent",
          },
        },
      });
    } else {
      await captureServerException(error, {
        distinctId: userId,
        userId,
        source: "api-route",
        feature: "unified-transactions",
        route: "/api/unified-transactions",
        sentry: {
          tags: {
            action: "unified_transactions_filtering",
            unified_transactions_statement: filteringContext.statementMode
              ? "true"
              : "false",
          },
          extra: {
            message: error instanceof Error ? error.message : String(error),
            view: filteringContext.view ?? "unknown",
            hasCategoryParam: filteringContext.hasCategoryParam ?? false,
            creditDebitType: filteringContext.creditDebitType ?? null,
            groupId:
              typeof filteringContext.groupId === "string" &&
              filteringContext.groupId.length > 0
                ? "present"
                : "absent",
            limit: filteringContext.limit,
            hasCursor: filteringContext.hasCursor ?? false,
            isAdminRoute: false,
            excludeRegisteredSettlements:
              filteringContext.excludeRegisteredSettlements ?? false,
            statementMode: filteringContext.statementMode ?? false,
            hasCreditCardAccountId:
              filteringContext.hasCreditCardAccountId ?? false,
            hasCreditCardAccountIds:
              filteringContext.hasCreditCardAccountIds ?? false,
            creditCardAccountIdsCount:
              filteringContext.creditCardAccountIdsCount ?? 0,
          },
        },
      });
    }
    console.error("Error fetching unified transactions:", error);
    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}
