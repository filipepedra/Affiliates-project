import {
  GEMINI_MODEL,
  GEMINI_STRUCTURED_MODEL,
  langchainModel,
  langchainModelStructured,
  validateLangChainGeminiConfig,
} from "@/lib/ai/langchain-gemini";
import {
  categorizationSchemas,
  type CategorizationSchemaName,
} from "@/lib/transactions/categorization/llm-schemas";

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

    const { prompt, schemaName } = (await request.json()) as {
      prompt?: string;
      schemaName?: CategorizationSchemaName;
    };

    if (!prompt) {
      return Response.json(
        {
          success: false,
          error: "Prompt is required",
        },
        { status: 400 }
      );
    }

    if (schemaName && !(schemaName in categorizationSchemas)) {
      return Response.json(
        {
          success: false,
          error: "Schema inválido",
        },
        { status: 400 }
      );
    }

    console.log("🤖 Categorize Transaction API: Processing categorization...");

    const modelToInvoke = schemaName
      ? langchainModelStructured.withStructuredOutput(
          categorizationSchemas[schemaName],
          {
            name: schemaName,
            method: "functionCalling",
          }
        )
      : langchainModel;

    const response = await modelToInvoke.invoke(prompt);
    const responseText =
      typeof response === "string"
        ? response
        : response && typeof response === "object"
          ? typeof (response as { content?: unknown }).content === "string"
            ? (response as { content: string }).content
            : JSON.stringify(response)
          : "";

    console.log("✅ Categorize Transaction API: LLM response received");

    return Response.json({
      success: true,
      response: responseText,
      model: schemaName ? GEMINI_STRUCTURED_MODEL : GEMINI_MODEL,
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
