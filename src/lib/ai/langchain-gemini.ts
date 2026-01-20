import { ChatGoogleGenerativeAI } from "@langchain/google-genai";

// Verificar se a API key está configurada
if (!process.env.GOOGLE_API_KEY) {
  throw new Error(
    "GOOGLE_API_KEY não está configurada. Adicione GOOGLE_API_KEY no arquivo .env.local"
  );
}

const DEFAULT_GEMINI_API_VERSION = "v1beta";
const allowedApiVersions = new Set(["v1", "v1beta"]);
const apiVersion =
  process.env.GOOGLE_GENAI_API_VERSION ?? DEFAULT_GEMINI_API_VERSION;
const STRUCTURED_OUTPUT_API_VERSION =
  apiVersion === "v1" ? "v1beta" : apiVersion;
const DEFAULT_GEMINI_MODEL = "gemini-3-flash-preview";
const baseModelName = process.env.GOOGLE_GENAI_MODEL ?? DEFAULT_GEMINI_MODEL;
const structuredModelName =
  process.env.GOOGLE_GENAI_STRUCTURED_MODEL ?? baseModelName;

if (!allowedApiVersions.has(apiVersion)) {
  throw new Error(
    `GOOGLE_GENAI_API_VERSION inválida. Use "v1" ou "v1beta".`
  );
}

const usingGemini3 =
  baseModelName.startsWith("gemini-3-") ||
  structuredModelName.startsWith("gemini-3-");

if (usingGemini3 && apiVersion === "v1") {
  throw new Error(
    'Gemini 3 requer GOOGLE_GENAI_API_VERSION="v1beta" para generateContent.'
  );
}

// Modelo com temperatura 0 (determinístico) - ideal para categorização
export const langchainModel = new ChatGoogleGenerativeAI({
  apiKey: process.env.GOOGLE_API_KEY,
  model: baseModelName,
  maxOutputTokens: 4096,
  temperature: 0,
  apiVersion,
});

// Modelo dedicado para structured output (requer v1beta para responseSchema/responseMimeType)
export const langchainModelStructured = new ChatGoogleGenerativeAI({
  apiKey: process.env.GOOGLE_API_KEY,
  model: structuredModelName,
  maxOutputTokens: 4096,
  temperature: 0,
  apiVersion: STRUCTURED_OUTPUT_API_VERSION,
});

// Modelo com temperatura 0.7 (criativo) - ideal para geração de texto
export const langchainModelCreative = new ChatGoogleGenerativeAI({
  apiKey: process.env.GOOGLE_API_KEY,
  model: baseModelName,
  maxOutputTokens: 4096,
  temperature: 0.7,
  apiVersion,
});

export const GEMINI_API_VERSION = apiVersion;
export const GEMINI_MODEL = baseModelName;
export const GEMINI_STRUCTURED_MODEL = structuredModelName;
export const GEMINI_STRUCTURED_API_VERSION = STRUCTURED_OUTPUT_API_VERSION;

// Função para validar a configuração
export function validateLangChainGeminiConfig() {
  if (!process.env.GOOGLE_API_KEY) {
    return {
      isValid: false,
      error: "GOOGLE_API_KEY não encontrada",
    };
  }

  if (!process.env.GOOGLE_API_KEY.startsWith("AIza")) {
    return {
      isValid: false,
      error: "GOOGLE_API_KEY parece estar em formato incorreto",
    };
  }

  if (process.env.GOOGLE_GENAI_API_VERSION) {
    const apiVersionFromEnv = process.env.GOOGLE_GENAI_API_VERSION;
    if (!allowedApiVersions.has(apiVersionFromEnv)) {
      return {
        isValid: false,
        error: 'GOOGLE_GENAI_API_VERSION inválida. Use "v1" ou "v1beta".',
      };
    }
  }

  return {
    isValid: true,
    error: null,
  };
}
