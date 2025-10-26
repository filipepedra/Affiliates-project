import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import {
  fetchUnifiedTransactions,
  isValidUnifiedTransactionType,
  UnifiedTransactionsError,
} from "@/lib/unified-transactions";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const creditDebitType = searchParams.get("type");
    const category = searchParams.get("category");

    if (!isValidUnifiedTransactionType(creditDebitType)) {
      return NextResponse.json(
        {
          success: false,
          error: "Parâmetro 'type' deve ser 'DEBITO' ou 'CREDITO'",
        },
        { status: 400 }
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

    const result = await fetchUnifiedTransactions({
      userId: user.id,
      creditDebitType,
      category,
    });

    return NextResponse.json({ success: true, data: result.data });
  } catch (error) {
    if (error instanceof UnifiedTransactionsError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.status }
      );
    }

    console.error("❌ Erro ao buscar transações unificadas:", error);
    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}
