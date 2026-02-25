/**
 * Universal LLM caller that works in both browser and server contexts
 *
 * - In browser: Uses fetch to call /api/categorize-transaction endpoint
 * - In server (Node.js): Calls langchainModel directly
 *
 * This allows categorization functions to work seamlessly in:
 * - Client components (admin pages, UI)
 * - API routes
 * - Cron jobs
 * - Scripts
 */
import type { ZodTypeAny } from "zod";
import { parsePositiveIntEnv } from "@/lib/env-utils";
import type { CategorizationSchemaName } from "./llm-schemas";
import { buildResponsePreview } from "./response-diagnostics";

type CallLLMOptions = {
  schemaName?: CategorizationSchemaName;
};

type StructuredFailureCode =
  | "invalid_json"
  | "schema_invalid"
  | "empty_response"
  | "timeout"
  | "provider_error";

type StructuredFailureDetails = {
  schemaName?: CategorizationSchemaName;
  attempt?: number;
  maxAttempts?: number;
  responseLength?: number;
  responseFingerprintSuffix?: string;
  parseCandidateCount?: number;
  parsedWithRepair?: boolean;
  repeatedFingerprint?: boolean;
  validationMessage?: string;
};

type StructuredErrorMetadata = Error & {
  structuredFailureCode?: StructuredFailureCode;
  structuredFailureDetails?: StructuredFailureDetails;
  retryable?: boolean;
};

const STRUCTURED_ERROR_NAME = "LLMStructuredResponseError";

const buildTimeoutError = (timeoutMs: number) => {
  const seconds = timeoutMs / 1000;
  const secondsLabel = Number.isInteger(seconds)
    ? String(seconds)
    : seconds.toFixed(1);
  const error = new Error(`Timeout: LLM took longer than ${secondsLabel}s`);
  error.name = "LLMTimeoutError";
  (error as Error & { timeoutMs?: number; timeoutSeconds?: number }).timeoutMs =
    timeoutMs;
  (
    error as Error & { timeoutMs?: number; timeoutSeconds?: number }
  ).timeoutSeconds = seconds;
  return error;
};

const shouldLogStructuredPreview =
  process.env.CATEGORIZATION_LOG_RESPONSE_PREVIEW === "true" &&
  process.env.NODE_ENV !== "production";
const shouldWarnTimeoutMisconfiguration = process.env.NODE_ENV !== "production";
let hasWarnedTimeoutMisconfiguration = false;

const getStructuredPreview = (response: string) =>
  shouldLogStructuredPreview ? buildResponsePreview(response) : undefined;

const buildFingerprintSuffix = (response: string): string => {
  let hash = 2166136261;
  for (let i = 0; i < response.length; i += 1) {
    hash ^= response.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0").slice(-6);
};

const buildStructuredFailureError = (
  code: StructuredFailureCode,
  message: string,
  details: StructuredFailureDetails = {}
): Error => {
  const error = new Error(message) as StructuredErrorMetadata;
  error.name = STRUCTURED_ERROR_NAME;
  error.structuredFailureCode = code;
  error.structuredFailureDetails = details;
  error.retryable = code !== "schema_invalid";
  return error;
};

const toCompactStructuredDetails = (details: StructuredFailureDetails) => ({
  schemaName: details.schemaName,
  attempt: details.attempt,
  maxAttempts: details.maxAttempts,
  responseLength: details.responseLength,
  parseCandidateCount: details.parseCandidateCount,
  parsedWithRepair: details.parsedWithRepair,
  responseFingerprintSuffix: details.responseFingerprintSuffix,
  repeatedFingerprint: details.repeatedFingerprint,
});

const buildStructuredRetryPrompt = (
  prompt: string,
  code: StructuredFailureCode,
  repeatedFingerprint: boolean
) => {
  if (code !== "invalid_json" && code !== "schema_invalid") {
    return prompt;
  }

  const baseInstruction =
    code === "invalid_json"
      ? "Retorne APENAS um JSON válido e parseável. Não inclua markdown, comentários ou texto fora do JSON."
      : "Retorne APENAS JSON que siga exatamente o schema solicitado: preserve nomes dos campos e tipos esperados.";
  const repeatedInstruction = repeatedFingerprint
    ? "A saída anterior repetiu o mesmo formato inválido. Corrija o formato antes de responder."
    : "Revise o formato antes de responder.";

  return `${prompt}\n\n[Structured output correction]\n${baseInstruction}\n${repeatedInstruction}`;
};

const withHardTimeout = async <T>(
  fn: () => Promise<T>,
  timeoutMs: number,
  onTimeout?: () => void
): Promise<T> => {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      if (onTimeout) {
        onTimeout();
      }
      reject(buildTimeoutError(timeoutMs));
    }, timeoutMs);
  });

  try {
    return await Promise.race([fn(), timeoutPromise]);
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
};

export async function callLLM(
  prompt: string,
  options: CallLLMOptions = {}
): Promise<string> {
  const HARD_TIMEOUT_MS = parsePositiveIntEnv(
    process.env.CATEGORIZATION_HARD_TIMEOUT_MS,
    120000
  );
  const STRUCTURED_RESPONSE_RETRIES = parsePositiveIntEnv(
    process.env.CATEGORIZATION_STRUCTURED_PARSE_RETRIES,
    1
  );
  const STRUCTURED_TOTAL_TIMEOUT_MS = parsePositiveIntEnv(
    process.env.CATEGORIZATION_STRUCTURED_TOTAL_TIMEOUT_MS,
    HARD_TIMEOUT_MS * (STRUCTURED_RESPONSE_RETRIES + 1)
  );
  if (
    shouldWarnTimeoutMisconfiguration &&
    !hasWarnedTimeoutMisconfiguration &&
    STRUCTURED_TOTAL_TIMEOUT_MS < HARD_TIMEOUT_MS
  ) {
    hasWarnedTimeoutMisconfiguration = true;
    console.warn(
      `⚠️ LLM Caller: CATEGORIZATION_STRUCTURED_TOTAL_TIMEOUT_MS (${STRUCTURED_TOTAL_TIMEOUT_MS}ms) is lower than CATEGORIZATION_HARD_TIMEOUT_MS (${HARD_TIMEOUT_MS}ms). Structured total timeout will cap each attempt timeout.`
    );
  }

  try {
    // Detect if we're in a browser environment
    if (typeof window !== "undefined") {
      // Client-side: use fetch to call API endpoint
      console.log("🌐 LLM Caller: Using fetch (client-side)");

      const controller = new AbortController();
      const res = await withHardTimeout(
        () =>
          fetch("/api/categorize-transaction", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ prompt, schemaName: options.schemaName }),
            signal: controller.signal,
          }),
        HARD_TIMEOUT_MS,
        () => controller.abort()
      );

      if (!res.ok) {
        throw new Error(
          `API call failed with status ${res.status}: ${res.statusText}`
        );
      }

      const data = await res.json();

      if (!data.success) {
        throw new Error(data.error || "API returned success: false");
      }

      return data.response;
    }

    // Server-side: call Gemini API directly
    console.log("🖥️ LLM Caller: Using Gemini API directly (server-side)");

    // Dynamic import to avoid client-side execution
    const { generateGeminiText } = await import("@/lib/ai/gemini-client");
    const schemaName = options.schemaName;

    let schema: unknown;
    let zodSchema: ZodTypeAny | null = null;
    if (schemaName) {
      const { categorizationSchemas } = await import("./llm-schemas");
      zodSchema = categorizationSchemas[schemaName];
      if (!zodSchema) {
        throw new Error(`Unknown LLM schema: ${schemaName}`);
      }
      const { zodToJsonSchema } = await import("zod-to-json-schema");
      schema = zodToJsonSchema(zodSchema, {
        target: "openApi3",
        $refStrategy: "none",
      });
    }

    const structuredDeadlineMs = zodSchema
      ? Date.now() + STRUCTURED_TOTAL_TIMEOUT_MS
      : null;
    const resolveStructuredTimeoutMs = () => {
      if (!structuredDeadlineMs) {
        return HARD_TIMEOUT_MS;
      }

      const remainingMs = structuredDeadlineMs - Date.now();
      if (remainingMs <= 0) {
        throw buildTimeoutError(STRUCTURED_TOTAL_TIMEOUT_MS);
      }

      return Math.min(HARD_TIMEOUT_MS, remainingMs);
    };

    const requestGeminiText = (timeoutMs: number, requestPrompt = prompt) =>
      withHardTimeout(
        () =>
          generateGeminiText(requestPrompt, {
            schema,
          }),
        timeoutMs
      );

    const response = await requestGeminiText(
      zodSchema ? resolveStructuredTimeoutMs() : HARD_TIMEOUT_MS
    );

    if (typeof response !== "string") {
      if (zodSchema) {
        throw buildStructuredFailureError(
          "empty_response",
          "Gemini API returned a non-string structured response",
          {
            schemaName,
          }
        );
      }
      throw new Error("Gemini API returned an empty response");
    }

    if (!zodSchema) {
      return response;
    }

    const { parseJsonResponseWithDiagnostics } = await import("./llm-json");
    const maxAttempts = STRUCTURED_RESPONSE_RETRIES + 1;
    let structuredResponse = response;
    let previousInvalidFingerprint: string | null = null;
    let previousFailureCode: StructuredFailureCode | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const responseFingerprintSuffix =
        buildFingerprintSuffix(structuredResponse);
      const repeatedFingerprint =
        responseFingerprintSuffix === previousInvalidFingerprint;
      const responseLength = structuredResponse.length;
      const structuredPreview = getStructuredPreview(structuredResponse);

      if (structuredResponse.trim().length === 0) {
        console.warn(
          `⚠️ LLM Caller: Empty structured response for schema "${schemaName}"`,
          {
            attempt,
            maxAttempts,
            length: responseLength,
            fingerprint: responseFingerprintSuffix,
            ...(structuredPreview ? { preview: structuredPreview } : {}),
          }
        );

        if (attempt === maxAttempts) {
          throw buildStructuredFailureError(
            "empty_response",
            "Gemini response is empty for structured output",
            {
              schemaName,
              attempt,
              maxAttempts,
              responseLength,
              responseFingerprintSuffix,
            }
          );
        }

        previousInvalidFingerprint = responseFingerprintSuffix;
        previousFailureCode = "empty_response";
      } else {
        const parseResult =
          parseJsonResponseWithDiagnostics<unknown>(structuredResponse);
        const parsedResponse = parseResult.parsed;

        if (!parsedResponse) {
          const parseCandidateCount = parseResult.diagnostics.candidateCount;
          const parsedWithRepair = parseResult.diagnostics.parsedWithRepair;
          console.warn(
            `⚠️ LLM Caller: Invalid JSON for schema "${schemaName}"`,
            {
              attempt,
              maxAttempts,
              length: responseLength,
              candidates: parseCandidateCount,
              repaired: parsedWithRepair,
              fingerprint: responseFingerprintSuffix,
              repeatedFingerprint,
              ...(structuredPreview ? { preview: structuredPreview } : {}),
            }
          );

          if (attempt === maxAttempts) {
            throw buildStructuredFailureError(
              "invalid_json",
              "Gemini response is not valid JSON",
              {
                schemaName,
                attempt,
                maxAttempts,
                responseLength,
                responseFingerprintSuffix,
                parseCandidateCount,
                parsedWithRepair,
                repeatedFingerprint,
              }
            );
          }

          previousInvalidFingerprint = responseFingerprintSuffix;
          previousFailureCode = "invalid_json";
        } else {
          try {
            const validatedResponse = zodSchema.parse(parsedResponse);
            return JSON.stringify(validatedResponse);
          } catch (validationError) {
            const validationMessage =
              validationError instanceof Error
                ? validationError.message
                : String(validationError);
            console.warn(
              `⚠️ LLM Caller: Schema validation failed for "${schemaName}"`,
              {
                attempt,
                maxAttempts,
                length: responseLength,
                fingerprint: responseFingerprintSuffix,
                repeatedFingerprint,
                ...(structuredPreview ? { preview: structuredPreview } : {}),
              }
            );
            console.error(
              "❌ LLM Caller: Schema validation error:",
              validationMessage
            );

            if (attempt === maxAttempts) {
              throw buildStructuredFailureError(
                "schema_invalid",
                "Gemini response failed schema validation",
                {
                  schemaName,
                  attempt,
                  maxAttempts,
                  responseLength,
                  responseFingerprintSuffix,
                  repeatedFingerprint,
                  validationMessage,
                }
              );
            }

            previousInvalidFingerprint = responseFingerprintSuffix;
            previousFailureCode = "schema_invalid";
          }
        }
      }

      if (attempt < maxAttempts) {
        const retryPrompt = buildStructuredRetryPrompt(
          prompt,
          previousFailureCode ?? "provider_error",
          repeatedFingerprint
        );

        try {
          structuredResponse = await requestGeminiText(
            resolveStructuredTimeoutMs(),
            retryPrompt
          );
        } catch (retryError) {
          if (
            retryError instanceof Error &&
            retryError.name === "LLMTimeoutError"
          ) {
            throw retryError;
          }

          throw buildStructuredFailureError(
            "provider_error",
            "Gemini provider error during structured retry",
            {
              schemaName,
              attempt,
              maxAttempts,
            }
          );
        }
      }
    }

    throw new Error(
      "Unexpected: structured retry loop completed without resolution"
    );
  } catch (error) {
    const structuredError = error as StructuredErrorMetadata;
    if (structuredError?.structuredFailureCode) {
      console.error(
        `❌ LLM Caller: Structured failure code=${structuredError.structuredFailureCode}`,
        toCompactStructuredDetails(
          structuredError.structuredFailureDetails ?? {}
        )
      );
      throw error;
    }

    if (error instanceof Error && error.name === "LLMTimeoutError") {
      (error as StructuredErrorMetadata).structuredFailureCode = "timeout";
      (error as StructuredErrorMetadata).retryable = true;
      throw error;
    }

    if (options.schemaName && error instanceof Error) {
      const providerError = buildStructuredFailureError(
        "provider_error",
        error.message || "Gemini provider error",
        {
          schemaName: options.schemaName,
        }
      ) as StructuredErrorMetadata;
      providerError.cause = error;
      console.error("❌ LLM Caller: Error calling LLM:", error);
      throw providerError;
    }

    console.error("❌ LLM Caller: Error calling LLM:", error);
    throw error;
  }
}
