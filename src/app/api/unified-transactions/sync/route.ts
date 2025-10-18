import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { syncNewUnifiedTransactionsForUser } from "@/lib/sync-new-unified-transactions";
import { prisma } from "@/lib/prisma";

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

    // Sync unified transactions
    const result = await syncNewUnifiedTransactionsForUser(user.id);

    console.log(
      `✅ API: Sincronização concluída! ${result.totalProcessed} transações processadas`
    );

    return NextResponse.json({
      success: true,
      data: result,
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
