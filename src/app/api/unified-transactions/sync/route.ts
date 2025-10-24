import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { syncNewUnifiedTransactionsWithoutCategories } from "@/lib/sync-new-unified-transactions";
import { prisma } from "@/lib/prisma";
import { inngest } from "@/inngest/client";

export async function POST() {
  try {
    // Authenticate user
    const { userId: clerkUserId } = await auth();

    if (!clerkUserId) {
      return NextResponse.json(
        { success: false, error: "Usuário não autenticado" },
        { status: 401 }
      );
    }

    // Get user from database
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

    console.log(
      `🔄 API: Sincronizando transações unificadas para usuário ${user.id}...`
    );

    // Processar transações SEM categorização (rápido)
    const result = await syncNewUnifiedTransactionsWithoutCategories(user.id);

    console.log(
      `✅ API: ${result.totalProcessed} transações inseridas (sem categoria)`
    );

    // Se há transações para categorizar, enfileirar job
    if (result.needsCategorization) {
      await inngest.send({
        name: "transaction/categorize.requested",
        data: { userId: user.id },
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
    console.error("❌ API: Erro ao sincronizar transações unificadas:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Erro desconhecido",
      },
      { status: 500 }
    );
  }
}
