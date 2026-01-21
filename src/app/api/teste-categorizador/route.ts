import {
  GEMINI_MODEL,
  langchainModel,
  validateLangChainGeminiConfig,
} from "@/lib/ai/langchain-gemini";

export async function POST(request: Request) {
  try {
    // Validar configuração antes de fazer a requisição
    const configValidation = validateLangChainGeminiConfig();
    if (!configValidation.isValid) {
      return Response.json(
        {
          success: false,
          error: configValidation.error,
        },
        { status: 500 }
      );
    }

    const { prompt } = await request.json();

    console.log(
      "🧪 Testando Gemini via LangChain com prompt:",
      prompt || "prompt padrão"
    );

    const response = await langchainModel.invoke(
      prompt || "Olá, como você está?"
    );

    console.log("✅ Gemini via LangChain responded successfully");

    return Response.json({
      success: true,
      response: response.content,
      model: GEMINI_MODEL,
      framework: "langchain",
    });
  } catch (error) {
    console.error("❌ Error in Gemini:", error);
    return Response.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Erro desconhecido",
        timestamp: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}

// Rota GET para teste rápido
export async function GET() {
  try {
    // Validar configuração antes de fazer a requisição
    const configValidation = validateLangChainGeminiConfig();
    if (!configValidation.isValid) {
      return Response.json(
        {
          success: false,
          error: configValidation.error,
        },
        { status: 500 }
      );
    }

    console.log("🧪 Teste GET do Gemini via LangChain");

    const response = await langchainModel.invoke(
      "Responda apenas: 'Gemini está funcionando!'"
    );

    return Response.json({
      success: true,
      response: response.content,
      message: "API Gemini via LangChain funcionando perfeitamente!",
      framework: "langchain",
    });
  } catch (error) {
    console.error("❌ Error in GET test:", error);
    return Response.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Erro desconhecido",
      },
      { status: 500 }
    );
  }
}
