import { model, validateGeminiConfig } from "@/lib/ai/gemini";

export async function POST(request: Request) {
  try {
    // Validar configuração antes de fazer a requisição
    const configValidation = validateGeminiConfig();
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

    console.log("🧪 Testando Gemini com prompt:", prompt || "prompt padrão");

    const result = await model.generateContent(
      prompt || "Olá, como você está?"
    );
    const response = await result.response;

    console.log("✅ Gemini respondeu com sucesso");

    return Response.json({
      success: true,
      response: response.text(),
      model: "gemini-1.5-flash",
    });
  } catch (error) {
    console.error("❌ Erro no Gemini:", error);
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
    const configValidation = validateGeminiConfig();
    if (!configValidation.isValid) {
      return Response.json(
        {
          success: false,
          error: configValidation.error,
        },
        { status: 500 }
      );
    }

    console.log("🧪 Teste GET do Gemini");

    const result = await model.generateContent(
      "Responda apenas: 'Gemini está funcionando!'"
    );
    const response = await result.response;

    return Response.json({
      success: true,
      response: response.text(),
      message: "API Gemini funcionando perfeitamente!",
    });
  } catch (error) {
    console.error("❌ Erro no teste GET:", error);
    return Response.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Erro desconhecido",
      },
      { status: 500 }
    );
  }
}
