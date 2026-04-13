import { NextResponse } from "next/server";
import { syncNewUnifiedTransactionsWithoutCategories } from "@/lib/sync-new-unified-transactions";
import { inngest } from "@/inngest/client";
import { requireUser } from "@/lib/auth-helpers";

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

export async function POST(request: Request) {
  try {
    const authResult = await requireUser({
      request,
      routeGroup: "unified_transactions_sync",
    });
    if ("error" in authResult) {
      return buildAuthErrorResponse(authResult.error);
    }
    const userId = authResult.user.id;

    console.log(
      `🔄 API: Sincronizando transações unificadas para usuário ${userId}...`
    );

    // Processar transações SEM categorização (rápido)
    const result = await syncNewUnifiedTransactionsWithoutCategories(userId);

    console.log(
      `✅ API: ${result.totalProcessed} transações inseridas (sem categoria)`
    );

    // Se há transações para categorizar, enfileirar job
    if (result.needsCategorization) {
      await inngest.send({
        name: "transaction/categorize.requested",
        data: { userId },
      });

      console.log(
        `📤 Job de categorização enfileirado para ${result.uncategorizedCount} transações`
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        totalProcessed: result.totalProcessed,
        categorizationInProgress: result.needsCategorization,
        uncategorizedCount: result.uncategorizedCount || 0,
      },
    });
  } catch (error) {
    console.error("❌ API: Error syncing unified transactions:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Erro desconhecido",
      },
      { status: 500 }
    );
  }
}
