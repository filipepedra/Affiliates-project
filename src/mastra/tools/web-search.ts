import { createTool, type Tool } from "@mastra/core/tools";
import type { MCPClient } from "@mastra/mcp";
import { z } from "zod";
import { captureServerException } from "@/lib/telemetry/server-exception";

export const FIRECRAWL_TOOL_NAMES = [
  "firecrawl_search",
  "firecrawl_scrape",
  "firecrawl_extract",
  "firecrawl_agent",
  "firecrawl_agent_status",
] as const;

const FIRECRAWL_SERVER_NAME = "firecrawl";
const DEFAULT_MCP_URL = "https://mcp.firecrawl.dev/v2/mcp";
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_DEEP_RESEARCH_TIMEOUT_MS = 270_000;
const DEFAULT_DEEP_RESEARCH_POLL_INTERVAL_MS = 15_000;

const looseInputSchema = z.record(z.unknown()).default({});
const firecrawlSearchInputSchema = z
  .object({
    query: z.string().min(1),
    limit: z.number().int().positive().optional(),
  })
  .passthrough();
const firecrawlScrapeInputSchema = z
  .object({
    url: z.string().min(1),
  })
  .passthrough();
const firecrawlExtractInputSchema = z
  .object({
    urls: z.array(z.string().min(1)).optional(),
    url: z.string().min(1).optional(),
    prompt: z.string().optional(),
    schema: z.unknown().optional(),
  })
  .passthrough();
const firecrawlAgentInputSchema = z
  .object({
    prompt: z.string().min(1).optional(),
    query: z.string().min(1).optional(),
  })
  .passthrough();
const firecrawlAgentStatusInputSchema = z
  .object({
    id: z.string().min(1),
  })
  .passthrough();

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

const FIRECRAWL_TOOL_DESCRIPTIONS: Record<FirecrawlToolName, string> = {
  firecrawl_search:
    "Busca paginas publicas na web via Firecrawl MCP. Use como primeira escolha para fatos publicos atuais e perguntas simples como Selic, cambio, noticias ou fontes oficiais.",
  firecrawl_scrape:
    "Le o conteudo de uma URL publica conhecida via Firecrawl MCP. Use depois de firecrawl_search quando uma fonte especifica precisa ser confirmada.",
  firecrawl_extract:
    "Extrai dados estruturados de URLs publicas conhecidas via Firecrawl MCP. Use quando a pergunta exigir um campo especifico em paginas ja escolhidas.",
  firecrawl_agent:
    "Executa uma pesquisa publica ampla e assincrona via Firecrawl MCP. Use apenas para investigacoes de varias fontes ou perguntas complexas; nao use para consultas simples como taxa Selic.",
  firecrawl_agent_status:
    "Consulta o status de uma pesquisa assincrona iniciada por firecrawl_agent. Use apenas para acompanhar jobs existentes.",
};
const FIRECRAWL_TOOL_INPUT_SCHEMAS: Record<FirecrawlToolName, z.ZodTypeAny> = {
  firecrawl_search: firecrawlSearchInputSchema,
  firecrawl_scrape: firecrawlScrapeInputSchema,
  firecrawl_extract: firecrawlExtractInputSchema,
  firecrawl_agent: firecrawlAgentInputSchema,
  firecrawl_agent_status: firecrawlAgentStatusInputSchema,
};

type FirecrawlClientFactory = (config: {
  url: URL;
  apiKey: string;
  timeoutMs: number;
}) =>
  | Pick<MCPClient, "listToolsets">
  | Promise<Pick<MCPClient, "listToolsets">>;

type FirecrawlRuntimeOptions = {
  clientFactory?: FirecrawlClientFactory;
  env?: NodeJS.ProcessEnv;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  pollIntervalMs?: number;
};

export type FirecrawlToolErrorCode =
  | "mcp_config_missing"
  | "mcp_config_invalid"
  | "mcp_discovery_failed"
  | "mcp_tool_unavailable"
  | "mcp_execution_failed"
  | "mcp_rate_limited"
  | "mcp_timeout"
  | "firecrawl_agent_failed"
  | "firecrawl_agent_timeout"
  | "firecrawl_agent_missing_job_id";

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

  const urlValue =
    env.FIRECRAWL_MCP_URL?.trim() ||
    (env.FIRECRAWL_API_URL?.trim()
      ? `${env.FIRECRAWL_API_URL.trim().replace(/\/+$/, "")}/v2/mcp`
      : DEFAULT_MCP_URL);

  try {
    return {
      apiKey,
      url: new URL(urlValue),
      requestTimeoutMs: parsePositiveInteger(
        env.FIRECRAWL_REQUEST_TIMEOUT_MS,
        DEFAULT_REQUEST_TIMEOUT_MS
      ),
      deepResearchTimeoutMs: parsePositiveInteger(
        env.FIRECRAWL_DEEP_RESEARCH_TIMEOUT_MS,
        DEFAULT_DEEP_RESEARCH_TIMEOUT_MS
      ),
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
}: {
  url: URL;
  apiKey: string;
  timeoutMs: number;
}) {
  const { MCPClient } = await import("@mastra/mcp");

  return new MCPClient({
    id: "teller-agent-firecrawl",
    timeout: timeoutMs,
    servers: {
      [FIRECRAWL_SERVER_NAME]: {
        url,
        requestInit: {
          headers: {
            Authorization: `Bearer ${apiKey}`,
          },
        },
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

  tool.inputSchema = looseInputSchema as unknown as Tool["inputSchema"];

  return tool;
}

export async function discoverFirecrawlTools(
  options: FirecrawlRuntimeOptions = {}
): Promise<FirecrawlToolMap> {
  const env = options.env ?? process.env;
  const config = resolveFirecrawlConfig(env);
  const clientFactory = options.clientFactory ?? createFirecrawlMcpClient;
  const client = await clientFactory({
    url: config.url,
    apiKey: config.apiKey,
    timeoutMs: config.requestTimeoutMs,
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

function normalizeFirecrawlInput(
  toolName: FirecrawlToolName,
  input: Record<string, unknown>
) {
  if (
    toolName === "firecrawl_extract" &&
    !Array.isArray(input.urls) &&
    typeof input.url === "string" &&
    input.url.trim()
  ) {
    const { url, ...rest } = input;

    return {
      ...rest,
      urls: [url],
    };
  }

  if (
    toolName === "firecrawl_search" &&
    typeof input.q === "string" &&
    input.q.trim() &&
    typeof input.query !== "string"
  ) {
    return {
      ...input,
      query: input.q,
    };
  }

  if (
    toolName === "firecrawl_agent" &&
    typeof input.query === "string" &&
    input.query.trim() &&
    typeof input.prompt !== "string"
  ) {
    return {
      ...input,
      prompt: input.query,
    };
  }

  if (
    toolName === "firecrawl_agent_status" &&
    typeof input.jobId === "string" &&
    input.jobId.trim() &&
    typeof input.id !== "string"
  ) {
    return {
      ...input,
      id: input.jobId,
    };
  }

  return input;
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
  const tools = await discoverFirecrawlTools(options);
  const tool = tools[toolName];

  if (!tool?.execute) {
    throw new FirecrawlToolError(
      "mcp_tool_unavailable",
      `Firecrawl MCP tool ${toolName} is unavailable.`,
      { toolName }
    );
  }

  const result = await tool.execute(
    normalizeFirecrawlInput(toolName, input),
    context
  );

  return assertMcpToolResult(result, toolName);
}

function findFirstStringByKey(
  value: unknown,
  keys: Set<string>
): string | null {
  if (typeof value === "string") {
    const trimmedValue = value.trim();

    if (
      (trimmedValue.startsWith("{") && trimmedValue.endsWith("}")) ||
      (trimmedValue.startsWith("[") && trimmedValue.endsWith("]"))
    ) {
      try {
        return findFirstStringByKey(JSON.parse(trimmedValue), keys);
      } catch {
        return null;
      }
    }

    return null;
  }

  if (!value || typeof value !== "object") {
    return null;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const nested = findFirstStringByKey(item, keys);
      if (nested) {
        return nested;
      }
    }

    return null;
  }

  for (const [key, nestedValue] of Object.entries(value)) {
    if (keys.has(key) && typeof nestedValue === "string" && nestedValue) {
      return nestedValue;
    }

    const nested = findFirstStringByKey(nestedValue, keys);
    if (nested) {
      return nested;
    }
  }

  return null;
}

function extractAgentJobId(value: unknown) {
  return findFirstStringByKey(
    value,
    new Set(["id", "jobId", "job_id", "agentId", "agent_id"])
  );
}

function extractAgentStatus(value: unknown) {
  return findFirstStringByKey(value, new Set(["status"]));
}

async function executeFirecrawlAgentWithPolling(
  input: Record<string, unknown>,
  context: ToolExecutionContext,
  options: FirecrawlRuntimeOptions
) {
  const config = resolveFirecrawlConfig(options.env ?? process.env);
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise(resolve => setTimeout(resolve, ms)));
  const pollIntervalMs =
    options.pollIntervalMs ?? DEFAULT_DEEP_RESEARCH_POLL_INTERVAL_MS;
  const startedAt = now();
  const agentStart = await executeMcpTool(
    "firecrawl_agent",
    input,
    context,
    options
  );
  const jobId = extractAgentJobId(agentStart);

  if (!jobId) {
    throw new FirecrawlToolError(
      "firecrawl_agent_missing_job_id",
      "Firecrawl agent did not return a job id.",
      { toolName: "firecrawl_agent" }
    );
  }

  let latestStatus: unknown = agentStart;

  while (now() - startedAt <= config.deepResearchTimeoutMs) {
    const status = extractAgentStatus(latestStatus);

    if (status === "completed") {
      return latestStatus;
    }

    if (status === "failed") {
      throw new FirecrawlToolError(
        "firecrawl_agent_failed",
        "Firecrawl agent job failed.",
        { toolName: "firecrawl_agent" }
      );
    }

    await sleep(pollIntervalMs);
    latestStatus = await executeMcpTool(
      "firecrawl_agent_status",
      { id: jobId },
      context,
      options
    );
  }

  throw new FirecrawlToolError(
    "firecrawl_agent_timeout",
    "Firecrawl agent polling expired before completion.",
    { toolName: "firecrawl_agent", timedOut: true }
  );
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

      try {
        const data =
          toolName === "firecrawl_agent"
            ? await executeFirecrawlAgentWithPolling(
                safeInput,
                context,
                options
              )
            : await executeMcpTool(toolName, safeInput, context, options);

        return {
          ok: true,
          toolName,
          data,
        };
      } catch (error) {
        const toolError = classifyExecutionError(error, toolName);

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
  DEFAULT_DEEP_RESEARCH_POLL_INTERVAL_MS,
  DEFAULT_DEEP_RESEARCH_TIMEOUT_MS,
  DEFAULT_MCP_URL,
  DEFAULT_REQUEST_TIMEOUT_MS,
  classifyExecutionError,
  isMcpErrorResult,
  extractAgentJobId,
  extractAgentStatus,
  normalizeFirecrawlInput,
  relaxMcpToolInputSchema,
  resolveFirecrawlConfig,
};
