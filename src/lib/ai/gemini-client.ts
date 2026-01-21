import { GoogleGenAI } from "@google/genai";

type GenerateGeminiTextOptions = {
  schema?: unknown;
  maxOutputTokens?: number;
  temperature?: number;
  model?: string;
};

const DEFAULT_GEMINI_API_VERSION = "v1beta";
const allowedApiVersions = new Set(["v1", "v1beta"]);
const apiVersion =
  process.env.GOOGLE_GENAI_API_VERSION ?? DEFAULT_GEMINI_API_VERSION;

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

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (client) {
    return client;
  }

  if (!process.env.GOOGLE_API_KEY) {
    throw new Error(
      "GOOGLE_API_KEY não está configurada. Adicione GOOGLE_API_KEY no arquivo .env.local"
    );
  }

  client = new GoogleGenAI({
    apiKey: process.env.GOOGLE_API_KEY,
    apiVersion,
  });

  return client;
}

type GeminiTextResponse = {
  text: string;
};

function isGeminiTextResponse(value: unknown): value is GeminiTextResponse {
  if (!value || typeof value !== "object") {
    return false;
  }

  return (
    "text" in value && typeof (value as { text?: unknown }).text === "string"
  );
}

export async function generateGeminiText(
  prompt: string,
  options: GenerateGeminiTextOptions = {}
): Promise<string> {
  const ai = getClient();
  const usesSchema = Boolean(options.schema);
  const modelName =
    options.model ?? (usesSchema ? structuredModelName : baseModelName);

  if (usesSchema && apiVersion === "v1") {
    throw new Error(
      'Structured output requer GOOGLE_GENAI_API_VERSION="v1beta".'
    );
  }

  const start = Date.now();

  const config = {
    maxOutputTokens: options.maxOutputTokens ?? 4096,
    temperature: options.temperature ?? 0,
    ...(usesSchema
      ? {
          responseMimeType: "application/json",
          responseJsonSchema: options.schema,
        }
      : {}),
  };

  const response = await ai.models.generateContent({
    model: modelName,
    contents: prompt,
    config,
  });

  const durationMs = Date.now() - start;
  console.log(
    `✅ Gemini client: model=${modelName} apiVersion=${apiVersion} schema=${usesSchema} durationMs=${durationMs}`
  );

  if (!isGeminiTextResponse(response)) {
    throw new Error("Gemini API retornou resposta vazia");
  }

  return response.text;
}

export const GEMINI_API_VERSION = apiVersion;
export const GEMINI_MODEL = baseModelName;
export const GEMINI_STRUCTURED_MODEL = structuredModelName;
