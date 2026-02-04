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

type CallLLMOptions = {
  schemaName?: CategorizationSchemaName;
};

const RESPONSE_PREVIEW_MAX_CHARS = 240;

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

const buildResponsePreview = (
  response: string,
  maxChars = RESPONSE_PREVIEW_MAX_CHARS
): string => {
  const condensed = response
    .replace(/\s+/g, " ")
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[EMAIL]")
    .replace(
      /\b(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?\d{4,5}[-.\s]?\d{4}\b/g,
      "[PHONE]"
    )
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[CPF]")
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, "[CNPJ]")
    .replace(/\d/g, "X")
    .trim();

  return condensed.slice(0, maxChars);
};

const shouldLogStructuredPreview =
  process.env.CATEGORIZATION_LOG_RESPONSE_PREVIEW === "true" &&
  process.env.NODE_ENV !== "production";
const shouldWarnTimeoutMisconfiguration = process.env.NODE_ENV !== "production";
let hasWarnedTimeoutMisconfiguration = false;

const getStructuredPreviewLog = (response: string) =>
  shouldLogStructuredPreview
    ? `, preview="${buildResponsePreview(response)}"`
    : "";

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
    } else {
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
      const requestGeminiText = (timeoutMs: number) =>
        withHardTimeout(
          () =>
            generateGeminiText(prompt, {
              schema,
            }),
          timeoutMs
        );

      const response = await requestGeminiText(
        zodSchema ? resolveStructuredTimeoutMs() : HARD_TIMEOUT_MS
      );

      if (typeof response === "string") {
        if (zodSchema) {
          const { parseJsonResponse } = await import("./llm-json");
          const maxAttempts = STRUCTURED_RESPONSE_RETRIES + 1;
          let structuredResponse = response;

          for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
            const parsedResponse =
              parseJsonResponse<unknown>(structuredResponse);
            if (!parsedResponse) {
              console.warn(
                `⚠️ LLM Caller: Invalid JSON for schema "${schemaName}" (attempt ${attempt}/${maxAttempts}, length=${structuredResponse.length}${getStructuredPreviewLog(structuredResponse)})`
              );

              if (attempt === maxAttempts) {
                throw new Error("Gemini response is not valid JSON");
              }
            } else {
              try {
                zodSchema.parse(parsedResponse);
                return structuredResponse;
              } catch (validationError) {
                console.warn(
                  `⚠️ LLM Caller: Schema validation failed for "${schemaName}" (attempt ${attempt}/${maxAttempts}, length=${structuredResponse.length}${getStructuredPreviewLog(structuredResponse)})`
                );
                console.error(
                  "❌ LLM Caller: Schema validation error:",
                  validationError instanceof Error
                    ? validationError.message
                    : String(validationError)
                );

                if (attempt === maxAttempts) {
                  throw new Error("Gemini response failed schema validation");
                }
              }
            }

            structuredResponse = await requestGeminiText(
              resolveStructuredTimeoutMs()
            );
          }

          throw new Error(
            "Unexpected: structured retry loop completed without resolution"
          );
        }

        return response;
      }

      throw new Error("Gemini API returned an empty response");
    }
  } catch (error) {
    console.error("❌ LLM Caller: Error calling LLM:", error);
    throw error;
  }
}
