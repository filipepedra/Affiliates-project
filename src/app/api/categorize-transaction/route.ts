import { generateGeminiText } from "@/lib/ai/gemini-client";
import {
  GEMINI_MODEL,
  GEMINI_STRUCTURED_MODEL,
  validateLangChainGeminiConfig,
} from "@/lib/ai/langchain-gemini";
import {
  categorizationSchemas,
  type CategorizationSchemaName,
} from "@/lib/transactions/categorization/llm-schemas";
import { zodToJsonSchema } from "zod-to-json-schema";

function getResponseText(response: unknown): string {
  if (typeof response === "string") {
    return response;
  }

  if (response && typeof response === "object") {
    const content = (response as { content?: unknown }).content;
    if (typeof content === "string") {
      return content;
    }
    return JSON.stringify(response);
  }

  return "";
}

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

    let schema: unknown;
    if (schemaName) {
      const zodSchema = categorizationSchemas[schemaName];
      schema = zodToJsonSchema(zodSchema, {
        target: "openApi3",
        $refStrategy: "none",
      });
    }

    const response = await generateGeminiText(prompt, { schema });
    const responseText = getResponseText(response);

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
