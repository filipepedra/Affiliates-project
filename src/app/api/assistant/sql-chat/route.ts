import {
  createSqlDatabaseChain,
  validateSqlDatabaseConfig,
} from "@/lib/ai/sql-database-chain";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

interface ChatbotResponse {
  success: boolean;
  response?: string;
  error?: string;
  model?: string;
  timestamp?: string;
  sqlQuery?: string;
}

export async function POST(request: Request) {
  try {
    // Validar configuração antes de fazer a requisição
    const configValidation = validateSqlDatabaseConfig();
    if (!configValidation.isValid) {
      return NextResponse.json(
        {
          success: false,
          error: configValidation.error,
        },
        { status: 500 }
      );
    }

    const { message, conversationHistory } = await request.json();

    // Get user session for context
    let session;
    try {
      session = await auth();
    } catch (error) {
      console.warn("Could not get user session for context:", error);
    }

    if (!session?.userId) {
      return NextResponse.json(
        {
          success: false,
          error: "Usuário não autenticado",
        },
        { status: 401 }
      );
    }

    if (!message || typeof message !== "string") {
      return NextResponse.json(
        {
          success: false,
          error: "Mensagem é obrigatória",
        },
        { status: 400 }
      );
    }

    console.log("🤖 SQL Assistant recebeu mensagem:", message);

    // Get user from database to get userId
    const dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      return NextResponse.json(
        {
          success: false,
          error: "Usuário não encontrado no banco de dados",
        },
        { status: 404 }
      );
    }

    // Criar o SqlDatabaseChain
    const chain = await createSqlDatabaseChain();

    // Executar a consulta
    const response = await chain.invoke({
      input: message,
      userId: dbUser.id,
    });

    console.log("✅ SQL Assistant respondeu com sucesso");

    return NextResponse.json({
      success: true,
      response: response.content || response,
      model: "gemini-2.5-flash",
      framework: "langchain-sql",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("❌ Erro no SQL Assistant:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Erro desconhecido",
        timestamp: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}
