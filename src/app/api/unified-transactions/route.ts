import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";
import {
  fetchUnifiedTransactions,
  parseUnifiedTransactionsQuery,
  UnifiedTransactionsError,
} from "@/lib/unified-transactions";
import { CategoryNormalizationContractError } from "@/lib/categories/category-display";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  let filteringContext: {
    view?: string;
    hasCategoryParam?: boolean;
    creditDebitType?: string;
    groupId?: string;
    excludeInternalGroupTransfers?: boolean;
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

    // Buscar usuário autenticado
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) {
      return NextResponse.json(
        { success: false, error: "Usuário não autenticado" },
        { status: 401 }
      );
    }

    // Buscar o usuário no banco pelo Clerk ID
    const user = await prisma.user.findUnique({
      where: { clerkId: clerkUserId },
      select: { id: true },
    });

    if (!user) {
      return NextResponse.json(
        { success: false, error: "Usuário não encontrado no banco de dados" },
        { status: 404 }
      );
    }

    const {
      creditDebitType,
      category,
      view,
      limit,
      days,
      eligibleOnly,
      groupId,
      excludeInternalGroupTransfers,
      excludeRegisteredSettlements,
    } = parsedQuery.params;
    filteringContext = {
      view,
      hasCategoryParam: Boolean(category),
      creditDebitType,
      groupId,
      excludeInternalGroupTransfers,
      excludeRegisteredSettlements,
    };

    const result = await fetchUnifiedTransactions({
      userId: user.id,
      creditDebitType,
      category,
      view,
      limit,
      days,
      eligibleOnly,
      groupId,
      excludeInternalGroupTransfers,
      excludeRegisteredSettlements,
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
