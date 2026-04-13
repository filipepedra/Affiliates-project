import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import {
  fetchUnifiedTransactions,
  parseUnifiedTransactionsQuery,
  UnifiedTransactionsError,
} from "@/lib/unified-transactions";
import { CategoryNormalizationContractError } from "@/lib/categories/category-display";
import { requireUser } from "@/lib/auth-helpers";

export const dynamic = "force-dynamic";

function buildAuthErrorResponse(errorResponse: NextResponse) {
  if (errorResponse.status === 404) {
    return NextResponse.json(
      { success: false, error: "Usuário não encontrado no banco de dados" },
      { status: 404 }
    );
  }

  return NextResponse.json(
    { success: false, error: "Usuário não autenticado" },
    { status: errorResponse.status === 403 ? 403 : 401 }
  );
}

export async function GET(request: NextRequest) {
  let filteringContext: {
    view?: string;
    hasCategoryParam?: boolean;
    creditDebitType?: string;
    groupId?: string;
    excludeRegisteredSettlements?: boolean;
  } = {};

  try {
    const { searchParams } = new URL(request.url);
    const parsedQuery = parseUnifiedTransactionsQuery(searchParams);
    if (!parsedQuery.ok) {
      return NextResponse.json(
        { success: false, error: parsedQuery.error.message },
        { status: parsedQuery.error.status }
      );
    }

    const authResult = await requireUser({
      request,
      routeGroup: "unified_transactions",
    });
    if ("error" in authResult) {
      return buildAuthErrorResponse(authResult.error);
    }

    const userId = authResult.user.id;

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
    filteringContext = {
      view,
      hasCategoryParam: Boolean(category),
      creditDebitType,
      groupId,
      excludeRegisteredSettlements,
    };

    const result = await fetchUnifiedTransactions({
      userId,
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

    if (error instanceof CategoryNormalizationContractError) {
      Sentry.captureException(error, {
        tags: {
          category_normalization_contract: "true",
        },
        extra: {
          view: filteringContext.view ?? "unknown",
          hasCategoryParam: filteringContext.hasCategoryParam ?? false,
          creditDebitType: filteringContext.creditDebitType ?? null,
          groupId:
            typeof filteringContext.groupId === "string" &&
            filteringContext.groupId.length > 0
              ? "present"
              : "absent",
        },
      });
    } else {
      Sentry.captureException(error, {
        tags: {
          action: "unified_transactions_filtering",
        },
        extra: {
          message: error instanceof Error ? error.message : String(error),
          ...filteringContext,
        },
      });
    }
    console.error("❌ Error fetching unified transactions:", error);
    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}
