import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { buildJsonAuthErrorResponse, requireUser } from "@/lib/auth-helpers";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const authResult = await requireUser({
      request,
      routeGroup: "unified_transactions_status",
    });
    if ("error" in authResult) {
      return buildJsonAuthErrorResponse(authResult.error, {
        unauthorizedMessage: "Não autorizado",
        userNotFoundMessage: "Usuário não encontrado",
        serverErrorMessage: "Erro de autenticação",
      });
    }
    const user = authResult.user;

    // Contar transações sem categoria que precisam de categorização
    const uncategorizedCount = await prisma.unifiedTransactions.count({
      where: {
        userId: user.id,
        category: null,
        isInvestment: false,
        sameHolder: false,
        isBillPayment: false,
      },
    });

    return NextResponse.json({
      isProcessing: uncategorizedCount > 0,
      uncategorizedCount,
    });
  } catch (error) {
    console.error("Error checking status:", error);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
