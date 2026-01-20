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
import type { CategorizationSchemaName } from "./llm-schemas";

type CallLLMOptions = {
  schemaName?: CategorizationSchemaName;
};

export async function callLLM(
  prompt: string,
  options: CallLLMOptions = {}
): Promise<string> {
  const HARD_TIMEOUT_MS = 20000;

  const buildTimeoutError = (timeoutMs: number) => {
    const seconds = Math.round(timeoutMs / 1000);
    const error = new Error(`Timeout: LLM levou mais de ${seconds}s`);
    error.name = "LLMTimeoutError";
    return error;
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

  try {
    // Detect if we're in a browser environment
    if (typeof window !== "undefined") {
      // Client-side: use fetch to call API endpoint
      console.log("🌐 LLM Caller: Usando fetch (client-side)");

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
      // Server-side: call langchainModel directly
      console.log("🖥️ LLM Caller: Usando langchainModel direto (server-side)");

      // Dynamic import to avoid client-side execution
      const { langchainModel, langchainModelStructured } = await import(
        "@/lib/ai/langchain-gemini"
      );
      const schemaName = options.schemaName;

      type LangChainInvokeable = {
        invoke: (
          input: string,
          options?: { signal?: AbortSignal }
        ) => Promise<{ content?: unknown }>;
      };

      const invokeWithTimeout = async (
        invokeable: LangChainInvokeable
      ): Promise<unknown> => {
        const controller = new AbortController();
        const invokeFn = invokeable.invoke.bind(invokeable);
        return await withHardTimeout(
          async () => {
            try {
              return await invokeFn(prompt, { signal: controller.signal });
            } catch (error) {
              if (error instanceof Error && error.name === "AbortError") {
                throw buildTimeoutError(HARD_TIMEOUT_MS);
              }
              if (error instanceof TypeError) {
                return await invokeFn(prompt);
              }
              throw error;
            }
          },
          HARD_TIMEOUT_MS,
          () => controller.abort()
        );
      };

      let maybeInvokeable: unknown = schemaName
        ? langchainModelStructured
        : langchainModel;
      if (schemaName) {
        const { categorizationSchemas } = await import("./llm-schemas");
        const schema = categorizationSchemas[schemaName];
        if (!schema) {
          throw new Error(`Unknown LLM schema: ${schemaName}`);
        }
        const modelWithSchema = (
          langchainModelStructured as {
            withStructuredOutput?: (
              schema: unknown,
              options?: { name?: string; method?: string }
            ) => unknown;
          }
        ).withStructuredOutput?.(schema, {
          name: schemaName,
          method: "functionCalling",
        });
        if (!modelWithSchema) {
          throw new Error("LangChain model does not support structured output");
        }
        maybeInvokeable = modelWithSchema;
      }
      if (
        typeof maybeInvokeable !== "object" ||
        maybeInvokeable === null ||
        typeof (maybeInvokeable as LangChainInvokeable).invoke !== "function"
      ) {
        throw new Error("LangChain model does not expose an invoke() method");
      }

      const invokeable = maybeInvokeable as LangChainInvokeable;
      let response: unknown;

      try {
        response = await invokeWithTimeout(invokeable);
      } catch (error) {
        if (
          schemaName &&
          error instanceof Error &&
          error.name === "LLMTimeoutError"
        ) {
          console.warn(
            "⚠️ LLM Caller: Structured call timed out. Retrying without schema."
          );
          response = await invokeWithTimeout(
            langchainModel as LangChainInvokeable
          );
        } else {
          throw error;
        }
      }

      if (response && typeof response === "object") {
        const maybeMessage = response as { content?: unknown };
        if (typeof maybeMessage.content === "string") {
          return maybeMessage.content;
        }
        return JSON.stringify(response);
      }

      if (typeof response === "string") {
        return response;
      }

      throw new Error("LangChain model returned empty response");
    }
  } catch (error) {
    console.error("❌ LLM Caller: Error calling LLM:", error);
    throw error;
  }
}
