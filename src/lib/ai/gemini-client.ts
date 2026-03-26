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
  throw new Error(`GOOGLE_GENAI_API_VERSION inválida. Use "v1" ou "v1beta".`);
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

type GeminiExtractionDiagnostics = {
  rootKeys: string[];
  attemptedPaths: string[];
  candidateCount?: number;
  partCount?: number;
};

const isNonEmptyText = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const extractGeminiText = (
  response: unknown
): { text: string | null; diagnostics: GeminiExtractionDiagnostics } => {
  const diagnostics: GeminiExtractionDiagnostics = {
    rootKeys:
      response && typeof response === "object" ? Object.keys(response) : [],
    attemptedPaths: [],
  };

  if (response instanceof GenerateContentResponse) {
    diagnostics.attemptedPaths.push("GenerateContentResponse.text");
    if (isNonEmptyText(response.text)) {
      return { text: response.text, diagnostics };
    }
  }

  if (!response || typeof response !== "object") {
    diagnostics.attemptedPaths.push("root");
    return { text: null, diagnostics };
  }

  const responseText = (response as { text?: unknown }).text;
  diagnostics.attemptedPaths.push("root.text");
  if (isNonEmptyText(responseText)) {
    return { text: responseText, diagnostics };
  }

  const nested = (response as { response?: unknown }).response;
  if (nested && typeof nested === "object") {
    const nestedText = (nested as { text?: unknown }).text;
    diagnostics.attemptedPaths.push("root.response.text");
    if (isNonEmptyText(nestedText)) {
      return { text: nestedText, diagnostics };
    }
  }

  const extractFromCandidates = (
    container: unknown,
    path: string
  ): string | null => {
    if (!container || typeof container !== "object") {
      return null;
    }

    const candidates = (container as { candidates?: unknown }).candidates;
    diagnostics.attemptedPaths.push(`${path}.candidates`);
    if (!Array.isArray(candidates) || candidates.length === 0) {
      return null;
    }

    diagnostics.candidateCount = candidates.length;
    for (const candidate of candidates) {
      if (!candidate || typeof candidate !== "object") {
        continue;
      }
      const content = (candidate as { content?: unknown }).content;
      if (!content || typeof content !== "object") {
        continue;
      }
      const parts = (content as { parts?: unknown }).parts;
      if (!Array.isArray(parts) || parts.length === 0) {
        continue;
      }

      diagnostics.partCount = parts.length;
      const text = parts
        .map(part =>
          part && typeof part === "object"
            ? (part as { text?: unknown }).text
            : null
        )
        .filter(isNonEmptyText)
        .join("\n")
        .trim();

      if (text.length > 0) {
        diagnostics.attemptedPaths.push(
          `${path}.candidates[].content.parts[].text`
        );
        return text;
      }
    }

    return null;
  };

  const rootCandidateText = extractFromCandidates(response, "root");
  if (rootCandidateText) {
    return { text: rootCandidateText, diagnostics };
  }

  if (nested) {
    const nestedCandidateText = extractFromCandidates(nested, "root.response");
    if (nestedCandidateText) {
      return { text: nestedCandidateText, diagnostics };
    }
  }

  return { text: null, diagnostics };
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

      const backoff = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt));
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

  const extraction = extractGeminiText(response);
  const text = extraction.text;
  if (!text) {
    throw new Error(
      `Gemini API retornou resposta vazia ou inválida (keys=${extraction.diagnostics.rootKeys.join(",")};paths=${extraction.diagnostics.attemptedPaths.join(">")};candidates=${extraction.diagnostics.candidateCount ?? 0};parts=${extraction.diagnostics.partCount ?? 0})`
    );
  }

  return text;
}

export const GEMINI_API_VERSION = apiVersion;
export const GEMINI_MODEL = baseModelName;
export const GEMINI_STRUCTURED_MODEL = structuredModelName;
