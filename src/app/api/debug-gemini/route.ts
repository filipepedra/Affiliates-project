import { validateLangChainGeminiConfig } from "@/lib/ai/langchain-gemini";

export async function GET() {
  const configValidation = validateLangChainGeminiConfig();

  return Response.json({
    configValidation,
    hasGoogleKey: !!process.env.GOOGLE_API_KEY,
    googleKeyLength: process.env.GOOGLE_API_KEY?.length || 0,
    googleKeyStart:
      process.env.GOOGLE_API_KEY?.substring(0, 10) || "não encontrada",
    nodeEnv: process.env.NODE_ENV,
    message: configValidation.isValid
      ? "✅ Gemini via LangChain configurado corretamente"
      : `❌ ${configValidation.error}`,
  });
}
