import {
  langchainModel,
  validateLangChainGeminiConfig,
} from "@/lib/ai/langchain-gemini";

/**
 * POST /api/categorize-transaction
 *
 * Generic LLM endpoint for transaction categorization.
 * Accepts a prompt and returns the LLM response.
 *
 * This endpoint is called by categorization functions from:
 * - lib/transactions/categorization/credit-card-transaction-categorization.ts
 * - lib/transactions/categorization/account-transaction-categorization.ts
 */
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

    if (!prompt) {
      return Response.json(
        {
          success: false,
          error: "Prompt is required",
        },
        { status: 400 }
      );
    }

    console.log("🤖 Categorize Transaction API: Processing categorization...");

    const response = await langchainModel.invoke(prompt);

    console.log("✅ Categorize Transaction API: LLM response received");

    return Response.json({
      success: true,
      response: response.content,
      model: "gemini-2.5-pro",
      framework: "langchain",
    });
  } catch (error) {
    console.error("❌ Categorize Transaction API: Error:", error);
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
