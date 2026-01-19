import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { AccessLevel } from "@prisma/client";

export const dynamic = "force-dynamic";




/**
 * GET endpoint para verificar o status de categorização de todos os usuários
 * Retorna quantas transações ainda precisam ser categorizadas em todos os usuários
 */
export async function GET() {
  try {
    const { userId: clerkUserId } = await auth();

    if (!clerkUserId) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    // Verificar se é admin
    const user = await prisma.user.findUnique({
      where: { clerkId: clerkUserId },
      select: { id: true, accessLevel: true },
    });

    if (!user || user.accessLevel !== AccessLevel.ADMIN) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Contar total de transações sem categoria em TODOS os usuários que precisam de categorização
    const uncategorizedCount = await prisma.unifiedTransactions.count({
      where: {
        category: null,
        isInvestment: false,
        sameHolder: false,
        isBillPayment: false,
      },
    });

    // Contar quantos usuários ainda têm transações sem categoria (otimizado com SQL direto)
    const usersWithUncategorized = await prisma.$queryRaw<
      Array<{ userId: string }>
    >`
      SELECT DISTINCT "userId" 
      FROM "UnifiedTransactions"
      WHERE "category" IS NULL 
        AND "isInvestment" = false 
        AND "sameHolder" = false 
        AND "isBillPayment" = false
    `;

    return NextResponse.json({
      isProcessing: uncategorizedCount > 0,
      uncategorizedCount,
      usersWithUncategorized: usersWithUncategorized.length,
    });
  } catch (error) {
    console.error("Error checking admin sync status:", error);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
