import { validateGeminiConfig } from "@/lib/ai/gemini";

export async function GET() {
  const configValidation = validateGeminiConfig();

  return Response.json({
    configValidation,
    hasGoogleKey: !!process.env.GOOGLE_API_KEY,
    googleKeyLength: process.env.GOOGLE_API_KEY?.length || 0,
    googleKeyStart:
      process.env.GOOGLE_API_KEY?.substring(0, 10) || "não encontrada",
    nodeEnv: process.env.NODE_ENV,
    message: configValidation.isValid
      ? "✅ Gemini configurado corretamente"
      : `❌ ${configValidation.error}`,
  });
}
