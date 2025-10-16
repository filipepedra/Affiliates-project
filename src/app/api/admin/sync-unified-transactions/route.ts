import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { AccessLevel } from "@prisma/client";
import { syncUnifiedTransactions } from "../../../../scripts/sync-unified-transactions";

export async function POST() {
  // Verificar se o usuário está autenticado e é admin
  let session;
  let dbUser;
  try {
    session = await auth();
    if (!session?.userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      return new NextResponse("User not found", { status: 404 });
    }

    if (dbUser.accessLevel !== AccessLevel.ADMIN) {
      return new NextResponse("Unauthorized", { status: 401 });
    }
  } catch (error) {
    console.error("Error authenticating user:", error);
    return new NextResponse("Authentication error", { status: 401 });
  }

  console.log(
    `🔄 Manual sync unified transactions triggered by user: ${dbUser.id} (${dbUser.name})`
  );

  try {
    // Executar a sincronização
    await syncUnifiedTransactions();

    return NextResponse.json({
      status: "success",
      message: "Sincronização de transações unificadas concluída com sucesso!",
      triggeredBy: session.userId,
      type: "manual",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("❌ Fatal error in sync unified transactions:", error);
    return NextResponse.json(
      {
        status: "error",
        message: "Erro interno ao sincronizar transações unificadas",
        error: error instanceof Error ? error.message : "Erro desconhecido",
        triggeredBy: session.userId,
        type: "manual",
        timestamp: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}
