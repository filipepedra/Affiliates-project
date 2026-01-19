import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";




export async function GET() {
  try {
    const { userId: clerkUserId } = await auth();

    if (!clerkUserId) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { clerkId: clerkUserId },
      select: { id: true },
    });

    if (!user) {
      return NextResponse.json(
        { error: "Usuário não encontrado" },
        { status: 404 }
      );
    }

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
