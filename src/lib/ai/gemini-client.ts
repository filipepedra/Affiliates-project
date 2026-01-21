import { ApiError, GenerateContentResponse, GoogleGenAI } from "@google/genai";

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

const DEFAULT_GEMINI_MAX_RETRIES = 2;
const DEFAULT_GEMINI_RETRY_BASE_DELAY_MS = 200;
const DEFAULT_GEMINI_RETRY_MAX_DELAY_MS = 2000;

const resolveRetryConfig = () => {
  const maxRetries = Number.parseInt(
    process.env.GOOGLE_GENAI_MAX_RETRIES ?? "",
    10
  );
  const baseDelayMs = Number.parseInt(
    process.env.GOOGLE_GENAI_RETRY_BASE_DELAY_MS ?? "",
    10
  );
  const maxDelayMs = Number.parseInt(
    process.env.GOOGLE_GENAI_RETRY_MAX_DELAY_MS ?? "",
    10
  );

  return {
    maxRetries: Number.isFinite(maxRetries)
      ? Math.max(0, maxRetries)
      : DEFAULT_GEMINI_MAX_RETRIES,
    baseDelayMs: Number.isFinite(baseDelayMs)
      ? Math.max(50, baseDelayMs)
      : DEFAULT_GEMINI_RETRY_BASE_DELAY_MS,
    maxDelayMs: Number.isFinite(maxDelayMs)
      ? Math.max(200, maxDelayMs)
      : DEFAULT_GEMINI_RETRY_MAX_DELAY_MS,
  };
};

const sleep = (ms: number) =>
  new Promise(resolve => {
    setTimeout(resolve, ms);
  });

const isRetryableGeminiError = (error: unknown): boolean => {
  if (error instanceof ApiError) {
    return [408, 429, 500, 502, 503, 504].includes(error.status);
  }

  if (!error || typeof error !== "object") {
    return false;
  }

  const status = (error as { status?: number }).status;
  if (typeof status === "number") {
    return [408, 429, 500, 502, 503, 504].includes(status);
  }

  return false;
};

const extractGeminiText = (response: unknown): string | null => {
  if (response instanceof GenerateContentResponse) {
    return typeof response.text === "string" && response.text.trim().length > 0
      ? response.text
      : null;
  }

  if (!response || typeof response !== "object") {
    return null;
  }

  const responseText = (response as { text?: unknown }).text;
  if (typeof responseText === "string" && responseText.trim().length > 0) {
    return responseText;
  }

  const nested = (response as { response?: unknown }).response;
  if (nested && typeof nested === "object") {
    const nestedText = (nested as { text?: unknown }).text;
    if (typeof nestedText === "string" && nestedText.trim().length > 0) {
      return nestedText;
    }
  }

  return null;
};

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

  const { maxRetries, baseDelayMs, maxDelayMs } = resolveRetryConfig();
  let response: GenerateContentResponse | null = null;

  for (let attempt = 0; ; attempt += 1) {
    try {
      response = await ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config,
      });
      break;
    } catch (error) {
      if (attempt >= maxRetries || !isRetryableGeminiError(error)) {
        throw error;
      }

      const backoff = Math.min(
        maxDelayMs,
        baseDelayMs * Math.pow(2, attempt)
      );
      const jitter = backoff * (0.5 + Math.random() * 0.5);
      console.warn(
        `⚠️ Gemini client: transient error, retrying attempt ${attempt + 1}/${
          maxRetries + 1
        } in ${Math.round(jitter)}ms`
      );
      await sleep(jitter);
    }
  }

  const durationMs = Date.now() - start;
  console.log(
    `✅ Gemini client: model=${modelName} apiVersion=${apiVersion} schema=${usesSchema} durationMs=${durationMs}`
  );

  if (!response) {
    throw new Error("Gemini API não retornou resposta");
  }

  const text = extractGeminiText(response);
  if (!text) {
    const responseKeys =
      response && typeof response === "object" ? Object.keys(response) : [];
    throw new Error(
      `Gemini API retornou resposta vazia ou inválida (keys=${responseKeys.join(
        ","
      )})`
    );
  }

  return text;
}

export const GEMINI_API_VERSION = apiVersion;
export const GEMINI_MODEL = baseModelName;
export const GEMINI_STRUCTURED_MODEL = structuredModelName;
