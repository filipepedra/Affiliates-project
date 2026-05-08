import { createTool, type Tool } from "@mastra/core/tools";
import type { MCPClient } from "@mastra/mcp";
import { z } from "zod";
import { captureServerException } from "@/lib/telemetry/server-exception";
import {
  FIRECRAWL_STREAM_WINDOW_APPROACHING_RATIO,
  FIRECRAWL_TURN_OBSERVABILITY_CONTEXT_KEYS,
} from "@/lib/teller-agent/firecrawl-observability";

export const FIRECRAWL_TOOL_NAMES = [
  "firecrawl_search",
  "firecrawl_scrape",
  "firecrawl_extract",
] as const;

const FIRECRAWL_SERVER_NAME = "firecrawl";
const FIRECRAWL_HOSTED_MCP_ORIGIN = "https://mcp.firecrawl.dev";
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const FIRECRAWL_QUERY_MAX_LENGTH = 500;
const FIRECRAWL_EXTRACT_PROMPT_MAX_LENGTH = 2_000;
const FIRECRAWL_URL_MAX_LENGTH = 2_048;
const PRIVATE_FINANCIAL_INPUT_PATTERN =
  /\b(?:eu|me|meu|minha|meus|minhas|my|user(?:'s)?|usuario|usu[aá]rio|cliente)\b[\s\S]{0,80}\b(?:transa[cç][oõ]es?|transactions?|saldos?|balances?|faturas?|bills?|contas?|accounts?|cart[oõ]es?|cards?|consentimentos?|consents?|gastos?|expenses?|gastei)\b|\b(?:transa[cç][oõ]es?|transactions?|saldos?|balances?|faturas?|bills?|contas?|accounts?|cart[oõ]es?|cards?|consentimentos?|consents?|gastos?|expenses?|gastei)\b[\s\S]{0,80}\b(?:eu|me|meu|minha|meus|minhas|my|user(?:'s)?|usuario|usu[aá]rio|cliente)\b/i;

const boundedText = (maxLength: number) => z.string().min(1).max(maxLength);
const boundedUrl = z.string().min(1).max(FIRECRAWL_URL_MAX_LENGTH);
const looseInputSchema = z.record(z.unknown()).default({});
const firecrawlSearchInputSchema = z
  .object({
    query: boundedText(FIRECRAWL_QUERY_MAX_LENGTH).optional(),
    q: boundedText(FIRECRAWL_QUERY_MAX_LENGTH).optional(),
    limit: z.number().int().positive().optional(),
  })
  .strict()
  .refine(input => Boolean(input.query || input.q), {
    message: "query is required",
  });
const firecrawlScrapeInputSchema = z
  .object({
    url: boundedUrl,
  })
  .strict();
const firecrawlExtractInputSchema = z
  .object({
    urls: z.array(boundedUrl).optional(),
    url: boundedUrl.optional(),
    prompt: z.string().max(FIRECRAWL_EXTRACT_PROMPT_MAX_LENGTH).optional(),
    schema: z.unknown().optional(),
  })
  .strict();
const firecrawlToolOutputSchema = z.object({
  ok: z.boolean(),
  toolName: z.enum(FIRECRAWL_TOOL_NAMES),
  data: z.unknown().optional(),
  failure: z
    .object({
      code: z.string(),
      message: z.string(),
      timedOut: z.boolean().optional(),
    })
    .optional(),
});

type FirecrawlToolName = (typeof FIRECRAWL_TOOL_NAMES)[number];
type FirecrawlToolMap = Partial<Record<FirecrawlToolName, Tool>>;
type FirecrawlToolOutput = z.infer<typeof firecrawlToolOutputSchema>;
type ToolExecutionContext = Parameters<NonNullable<Tool["execute"]>>[1];
type FirecrawlRequestContext = {
  get: (key: string) => unknown;
  set?: (key: string, value: unknown) => void;
};
type FirecrawlTurnMetrics = {
  callCount: number;
  failureCount: number;
  timeoutCount: number;
  toolCounts: Partial<Record<FirecrawlToolName, number>>;
  totalDurationMs: number;
  turnStartedAtMs: number;
  streamWindowMs?: number;
};

const FIRECRAWL_TOOL_DESCRIPTIONS: Record<FirecrawlToolName, string> = {
  firecrawl_search:
    "Busca paginas publicas na web via Firecrawl MCP. Use como primeira escolha para fatos publicos atuais e perguntas simples como Selic, cambio, noticias ou fontes oficiais.",
  firecrawl_scrape:
    "Le o conteudo de uma URL publica conhecida via Firecrawl MCP. Use depois de firecrawl_search quando uma fonte especifica precisa ser confirmada.",
  firecrawl_extract:
    "Extrai dados estruturados de URLs publicas conhecidas via Firecrawl MCP. Use quando a pergunta exigir um campo especifico em paginas ja escolhidas.",
};
const FIRECRAWL_TOOL_INPUT_SCHEMAS: Record<FirecrawlToolName, z.ZodTypeAny> = {
  firecrawl_search: firecrawlSearchInputSchema,
  firecrawl_scrape: firecrawlScrapeInputSchema,
  firecrawl_extract: firecrawlExtractInputSchema,
};
let discoveryCache: Promise<FirecrawlToolMap> | null = null;

type FirecrawlClientFactory = (config: {
  url: URL;
  apiKey: string;
  timeoutMs: number;
  useAuthorizationHeader: boolean;
}) =>
  | Pick<MCPClient, "listToolsets">
  | Promise<Pick<MCPClient, "listToolsets">>;

type FirecrawlRuntimeOptions = {
  clientFactory?: FirecrawlClientFactory;
  env?: NodeJS.ProcessEnv;
};

export type FirecrawlToolErrorCode =
  | "mcp_config_missing"
  | "mcp_config_invalid"
  | "mcp_discovery_failed"
  | "mcp_tool_unavailable"
  | "mcp_input_rejected"
  | "mcp_execution_failed"
  | "mcp_rate_limited"
  | "mcp_timeout";

export class FirecrawlToolError extends Error {
  readonly code: FirecrawlToolErrorCode;
  readonly toolName?: FirecrawlToolName;
  readonly timedOut: boolean;

  constructor(
    code: FirecrawlToolErrorCode,
    message: string,
    options?: {
      cause?: unknown;
      toolName?: FirecrawlToolName;
      timedOut?: boolean;
    }
  ) {
    super(message, { cause: options?.cause });
    this.name = "FirecrawlToolError";
    this.code = code;
    this.toolName = options?.toolName;
    this.timedOut = options?.timedOut ?? false;
  }
}

function parsePositiveInteger(value: string | undefined, fallback: number) {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }

  return parsed;
}

function resolveFirecrawlConfig(env: NodeJS.ProcessEnv = process.env) {
  const apiKey = env.FIRECRAWL_API_KEY?.trim();

  if (!apiKey) {
    throw new FirecrawlToolError(
      "mcp_config_missing",
      "FIRECRAWL_API_KEY is required for Teller Agent public web research."
    );
  }

  const explicitMcpUrl = env.FIRECRAWL_MCP_URL?.trim();
  const apiUrl = env.FIRECRAWL_API_URL?.trim();
  const hostedMcpUrl = `${FIRECRAWL_HOSTED_MCP_ORIGIN}/${encodeURIComponent(
    apiKey
  )}/v2/mcp`;
  const urlValue =
    explicitMcpUrl ||
    (apiUrl
      ? `${apiUrl.replace(/\/+$/, "")}/${encodeURIComponent(apiKey)}/v2/mcp`
      : hostedMcpUrl);

  try {
    const url = new URL(urlValue);

    return {
      apiKey,
      url,
      requestTimeoutMs: parsePositiveInteger(
        env.FIRECRAWL_REQUEST_TIMEOUT_MS,
        DEFAULT_REQUEST_TIMEOUT_MS
      ),
      useAuthorizationHeader: Boolean(explicitMcpUrl),
    };
  } catch (error) {
    throw new FirecrawlToolError(
      "mcp_config_invalid",
      "FIRECRAWL_MCP_URL must be a valid URL.",
      { cause: error }
    );
  }
}

async function createFirecrawlMcpClient({
  url,
  apiKey,
  timeoutMs,
  useAuthorizationHeader,
}: {
  url: URL;
  apiKey: string;
  timeoutMs: number;
  useAuthorizationHeader: boolean;
}) {
  const { MCPClient } = await import("@mastra/mcp");

  return new MCPClient({
    id: "teller-agent-firecrawl",
    timeout: timeoutMs,
    servers: {
      [FIRECRAWL_SERVER_NAME]: {
        url,
        ...(useAuthorizationHeader
          ? {
              requestInit: {
                headers: {
                  Authorization: `Bearer ${apiKey}`,
                },
              },
            }
          : {}),
      },
    },
  });
}

function isAllowedFirecrawlToolName(name: string): name is FirecrawlToolName {
  return FIRECRAWL_TOOL_NAMES.includes(name as FirecrawlToolName);
}

function relaxMcpToolInputSchema(tool: Tool | undefined) {
  if (!tool) {
    return tool;
  }

  return {
    ...tool,
    inputSchema: looseInputSchema as unknown as Tool["inputSchema"],
  };
}

export async function discoverFirecrawlTools(
  options: FirecrawlRuntimeOptions = {}
): Promise<FirecrawlToolMap> {
  const shouldUseCache = !options.env && !options.clientFactory;

  if (shouldUseCache && discoveryCache) {
    return discoveryCache;
  }

  const discoveryPromise = (async () => {
    const env = options.env ?? process.env;
    const config = resolveFirecrawlConfig(env);
    const clientFactory = options.clientFactory ?? createFirecrawlMcpClient;
    const client = await clientFactory({
      url: config.url,
      apiKey: config.apiKey,
      timeoutMs: config.requestTimeoutMs,
      useAuthorizationHeader: config.useAuthorizationHeader,
    });

    try {
      const toolsets = await client.listToolsets();
      const firecrawlTools = toolsets[FIRECRAWL_SERVER_NAME] ?? {};
      const allowedTools = Object.fromEntries(
        Object.entries(firecrawlTools).filter(([toolName]) =>
          isAllowedFirecrawlToolName(toolName)
        )
      ) as FirecrawlToolMap;

      if (Object.keys(allowedTools).length === 0) {
        throw new FirecrawlToolError(
          "mcp_tool_unavailable",
          "Firecrawl MCP discovery returned no allowed tools."
        );
      }

      const missingTools = FIRECRAWL_TOOL_NAMES.filter(
        toolName => !allowedTools[toolName]
      );

      if (missingTools.length > 0) {
        throw new FirecrawlToolError(
          "mcp_tool_unavailable",
          "Firecrawl MCP discovery did not return every required tool."
        );
      }

      return Object.fromEntries(
        FIRECRAWL_TOOL_NAMES.map(toolName => [
          toolName,
          relaxMcpToolInputSchema(allowedTools[toolName]),
        ])
      ) as FirecrawlToolMap;
    } catch (error) {
      if (error instanceof FirecrawlToolError) {
        throw error;
      }

      throw new FirecrawlToolError(
        "mcp_discovery_failed",
        "Could not discover Firecrawl MCP tools.",
        { cause: error }
      );
    }
  })();

  if (shouldUseCache) {
    discoveryCache = discoveryPromise.catch(error => {
      discoveryCache = null;
      throw error;
    });

    return discoveryCache;
  }

  return discoveryPromise;
}

function classifyExecutionError(
  error: unknown,
  toolName: FirecrawlToolName
): FirecrawlToolError {
  if (error instanceof FirecrawlToolError) {
    return error;
  }

  const message =
    error instanceof Error ? error.message.toLowerCase() : String(error);

  if (message.includes("rate limit") || message.includes("429")) {
    return new FirecrawlToolError(
      "mcp_rate_limited",
      "Firecrawl rate limit was reached.",
      { cause: error, toolName }
    );
  }

  if (message.includes("timeout") || message.includes("timed out")) {
    return new FirecrawlToolError(
      "mcp_timeout",
      "Firecrawl request timed out.",
      { cause: error, toolName, timedOut: true }
    );
  }

  return new FirecrawlToolError(
    "mcp_execution_failed",
    "Firecrawl MCP tool execution failed.",
    { cause: error, toolName }
  );
}

function isMcpErrorResult(value: unknown) {
  if (!value || typeof value !== "object") {
    return false;
  }

  const result = value as {
    error?: unknown;
    validationErrors?: unknown;
  };

  return result.error === true || result.validationErrors !== undefined;
}

function assertMcpToolResult(result: unknown, toolName: FirecrawlToolName) {
  if (!isMcpErrorResult(result)) {
    return result;
  }

  throw new FirecrawlToolError(
    "mcp_execution_failed",
    "Firecrawl MCP returned an error result.",
    { toolName }
  );
}

function assertTextGuardrails(value: unknown, maxLength: number) {
  if (typeof value !== "string") {
    return;
  }

  if (value.length > maxLength) {
    throw new FirecrawlToolError(
      "mcp_input_rejected",
      "Firecrawl input exceeds the allowed length."
    );
  }

  if (PRIVATE_FINANCIAL_INPUT_PATTERN.test(value)) {
    throw new FirecrawlToolError(
      "mcp_input_rejected",
      "Firecrawl input may contain private financial data."
    );
  }
}

function assertUrlGuardrails(value: unknown) {
  if (typeof value !== "string") {
    return;
  }

  if (value.length > FIRECRAWL_URL_MAX_LENGTH) {
    throw new FirecrawlToolError(
      "mcp_input_rejected",
      "Firecrawl URL input exceeds the allowed length."
    );
  }
}

function assertFirecrawlInputGuardrails(
  toolName: FirecrawlToolName,
  input: Record<string, unknown>
) {
  if (toolName === "firecrawl_search") {
    assertTextGuardrails(input["query"], FIRECRAWL_QUERY_MAX_LENGTH);
    return;
  }

  if (toolName === "firecrawl_scrape") {
    assertUrlGuardrails(input["url"]);
    return;
  }

  if (toolName === "firecrawl_extract") {
    const urls = input["urls"];

    if (Array.isArray(urls)) {
      urls.forEach(assertUrlGuardrails);
    }

    assertTextGuardrails(input["prompt"], FIRECRAWL_EXTRACT_PROMPT_MAX_LENGTH);
  }
}

function normalizeFirecrawlInput(
  toolName: FirecrawlToolName,
  input: Record<string, unknown>
) {
  if (toolName === "firecrawl_extract") {
    const { url, ...rest } = input;
    const urls = input["urls"];

    if (!Array.isArray(urls) && typeof url === "string" && url.trim()) {
      return {
        ...rest,
        urls: [url],
      };
    }

    return rest;
  }

  if (toolName === "firecrawl_search") {
    const { q, query, ...rest } = input;

    if (typeof query === "string" && query.trim()) {
      return {
        ...rest,
        query,
      };
    }

    if (typeof q === "string" && q.trim()) {
      return {
        ...rest,
        query: q,
      };
    }

    return rest;
  }

  return input;
}

function getFirecrawlRequestContext(
  context: ToolExecutionContext | undefined
): FirecrawlRequestContext | undefined {
  const maybeContext = context as
    | { requestContext?: Partial<FirecrawlRequestContext> }
    | undefined;
  const requestContext = maybeContext?.requestContext;

  if (typeof requestContext?.get !== "function") {
    return undefined;
  }

  return requestContext as FirecrawlRequestContext;
}

function readNumberContextValue(
  requestContext: FirecrawlRequestContext,
  key: string
) {
  const value = requestContext.get(key);

  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function isFirecrawlTurnMetrics(value: unknown): value is FirecrawlTurnMetrics {
  if (!value || typeof value !== "object") {
    return false;
  }

  const maybeMetrics = value as Partial<FirecrawlTurnMetrics>;

  return (
    typeof maybeMetrics.callCount === "number" &&
    typeof maybeMetrics.failureCount === "number" &&
    typeof maybeMetrics.timeoutCount === "number" &&
    typeof maybeMetrics.totalDurationMs === "number" &&
    typeof maybeMetrics.turnStartedAtMs === "number" &&
    Boolean(maybeMetrics.toolCounts) &&
    typeof maybeMetrics.toolCounts === "object"
  );
}

function resolveFirecrawlTurnMetrics(
  requestContext: FirecrawlRequestContext | undefined,
  fallbackStartedAtMs: number
): FirecrawlTurnMetrics {
  const existingMetrics = requestContext?.get(
    FIRECRAWL_TURN_OBSERVABILITY_CONTEXT_KEYS.metrics
  );

  if (isFirecrawlTurnMetrics(existingMetrics)) {
    return existingMetrics;
  }

  const turnStartedAtMs = requestContext
    ? readNumberContextValue(
        requestContext,
        FIRECRAWL_TURN_OBSERVABILITY_CONTEXT_KEYS.startedAtMs
      )
    : undefined;
  const metrics: FirecrawlTurnMetrics = {
    callCount: 0,
    failureCount: 0,
    timeoutCount: 0,
    toolCounts: {},
    totalDurationMs: 0,
    turnStartedAtMs: turnStartedAtMs ?? fallbackStartedAtMs,
    streamWindowMs: requestContext
      ? readNumberContextValue(
          requestContext,
          FIRECRAWL_TURN_OBSERVABILITY_CONTEXT_KEYS.streamWindowMs
        )
      : undefined,
  };

  requestContext?.set?.(
    FIRECRAWL_TURN_OBSERVABILITY_CONTEXT_KEYS.metrics,
    metrics
  );

  return metrics;
}

function recordFirecrawlToolObservation({
  context,
  error,
  startedAtMs,
  toolName,
}: {
  context: ToolExecutionContext | undefined;
  error?: FirecrawlToolError;
  startedAtMs: number;
  toolName: FirecrawlToolName;
}) {
  const completedAtMs = Date.now();
  const durationMs = completedAtMs - startedAtMs;
  const requestContext = getFirecrawlRequestContext(context);
  const metrics = resolveFirecrawlTurnMetrics(requestContext, startedAtMs);

  metrics.callCount += 1;
  metrics.totalDurationMs += durationMs;
  metrics.toolCounts[toolName] = (metrics.toolCounts[toolName] ?? 0) + 1;

  if (error) {
    metrics.failureCount += 1;
  }

  if (error?.timedOut) {
    metrics.timeoutCount += 1;
  }

  const elapsedSinceTurnStartMs = completedAtMs - metrics.turnStartedAtMs;
  const streamWindowUsageRatio = metrics.streamWindowMs
    ? elapsedSinceTurnStartMs / metrics.streamWindowMs
    : undefined;
  const streamWindowApproaching = Boolean(
    streamWindowUsageRatio !== undefined &&
    streamWindowUsageRatio >= FIRECRAWL_STREAM_WINDOW_APPROACHING_RATIO
  );
  const payload = {
    callCount: metrics.callCount,
    durationMs,
    elapsedSinceTurnStartMs,
    failureCode: error?.code,
    failureCount: metrics.failureCount,
    streamWindowApproaching,
    streamWindowMs: metrics.streamWindowMs,
    streamWindowUsageRatio,
    timedOut: error?.timedOut ?? false,
    timeoutCount: metrics.timeoutCount,
    toolCounts: metrics.toolCounts,
    toolName,
    toolsUsed: FIRECRAWL_TOOL_NAMES.filter(
      observedToolName => (metrics.toolCounts[observedToolName] ?? 0) > 0
    ),
    totalDurationMs: metrics.totalDurationMs,
  };

  if (error || streamWindowApproaching) {
    console.warn("[teller-agent][firecrawl] tool_observed", payload);
    return;
  }

  console.info("[teller-agent][firecrawl] tool_observed", payload);
}

async function captureFirecrawlFailure(
  error: FirecrawlToolError,
  toolName: FirecrawlToolName
) {
  console.warn("[teller-agent][firecrawl] tool_failed", {
    failureCode: error.code,
    toolName,
    timedOut: error.timedOut,
  });

  await captureServerException(error, {
    source: "mastra-tool",
    feature: "teller-agent",
    functionName: toolName,
    sentry: {
      tags: {
        "api.failure_code": error.code,
        "mastra.tool_id": toolName,
      },
      extra: {
        timedOut: error.timedOut,
      },
    },
  });
}

function safeFailure(
  toolName: FirecrawlToolName,
  error: FirecrawlToolError
): FirecrawlToolOutput {
  return {
    ok: false,
    toolName,
    failure: {
      code: error.code,
      message:
        "Nao consegui consultar a web publica com seguranca agora. Tente novamente em instantes.",
      timedOut: error.timedOut,
    },
  };
}

async function executeMcpTool(
  toolName: FirecrawlToolName,
  input: Record<string, unknown>,
  context: ToolExecutionContext,
  options: FirecrawlRuntimeOptions
) {
  const normalizedInput = normalizeFirecrawlInput(toolName, input);
  assertFirecrawlInputGuardrails(toolName, normalizedInput);

  const tools = await discoverFirecrawlTools(options);
  const tool = tools[toolName];

  if (!tool?.execute) {
    throw new FirecrawlToolError(
      "mcp_tool_unavailable",
      `Firecrawl MCP tool ${toolName} is unavailable.`,
      { toolName }
    );
  }

  const result = await tool.execute(normalizedInput, context);

  return assertMcpToolResult(result, toolName);
}

function buildFirecrawlTool(
  toolName: FirecrawlToolName,
  options: FirecrawlRuntimeOptions
) {
  return createTool({
    id: toolName,
    description: FIRECRAWL_TOOL_DESCRIPTIONS[toolName],
    inputSchema: FIRECRAWL_TOOL_INPUT_SCHEMAS[toolName],
    outputSchema: firecrawlToolOutputSchema,
    execute: async (input, context) => {
      const safeInput = input ?? {};
      const startedAtMs = Date.now();

      try {
        const data = await executeMcpTool(
          toolName,
          safeInput,
          context,
          options
        );

        recordFirecrawlToolObservation({
          context,
          startedAtMs,
          toolName,
        });

        return {
          ok: true,
          toolName,
          data,
        };
      } catch (error) {
        const toolError = classifyExecutionError(error, toolName);

        recordFirecrawlToolObservation({
          context,
          error: toolError,
          startedAtMs,
          toolName,
        });
        await captureFirecrawlFailure(toolError, toolName);

        return safeFailure(toolName, toolError);
      }
    },
  });
}

export function buildFirecrawlTools(options: FirecrawlRuntimeOptions = {}) {
  return Object.fromEntries(
    FIRECRAWL_TOOL_NAMES.map(toolName => [
      toolName,
      buildFirecrawlTool(toolName, options),
    ])
  ) as Record<FirecrawlToolName, ReturnType<typeof buildFirecrawlTool>>;
}

export const firecrawlTools = buildFirecrawlTools();

export const __private__ = {
  FIRECRAWL_HOSTED_MCP_ORIGIN,
  FIRECRAWL_STREAM_WINDOW_APPROACHING_RATIO,
  FIRECRAWL_TURN_OBSERVABILITY_CONTEXT_KEYS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  FIRECRAWL_EXTRACT_PROMPT_MAX_LENGTH,
  FIRECRAWL_QUERY_MAX_LENGTH,
  FIRECRAWL_URL_MAX_LENGTH,
  classifyExecutionError,
  isMcpErrorResult,
  normalizeFirecrawlInput,
  relaxMcpToolInputSchema,
  resolveFirecrawlConfig,
};
