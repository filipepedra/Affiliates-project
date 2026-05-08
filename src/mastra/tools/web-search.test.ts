/** @jest-environment node */

import {
  buildFirecrawlTools,
  discoverFirecrawlTools,
  FirecrawlToolError,
  FIRECRAWL_TOOL_NAMES,
  __private__,
  type FirecrawlToolErrorCode,
} from "./web-search";
import { captureServerException } from "@/lib/telemetry/server-exception";

jest.mock("@/lib/telemetry/server-exception", () => ({
  captureServerException: jest.fn(),
}));

const env = {
  NODE_ENV: "test",
  FIRECRAWL_API_KEY: "test-firecrawl-key",
  FIRECRAWL_MCP_URL: "https://mcp.firecrawl.dev/v2/mcp",
  FIRECRAWL_REQUEST_TIMEOUT_MS: "30000",
} as NodeJS.ProcessEnv;

function createToolsets(
  tools: Record<string, { execute?: jest.Mock } | undefined>
) {
  return {
    firecrawl: tools,
  };
}

function createClientFactory(
  toolsets: Record<string, Record<string, { execute?: jest.Mock } | undefined>>
) {
  return jest.fn(() => ({
    listToolsets: jest.fn().mockResolvedValue(toolsets),
  }));
}

function createAllowedToolMocks() {
  return Object.fromEntries(
    FIRECRAWL_TOOL_NAMES.map(toolName => [
      toolName,
      {
        inputSchema: {
          "~standard": {
            vendor: "json-schema",
            version: 1,
          },
        },
        execute: jest.fn().mockResolvedValue({ ok: true, source: toolName }),
      },
    ])
  ) as Record<
    (typeof FIRECRAWL_TOOL_NAMES)[number],
    { execute: jest.Mock; inputSchema: unknown }
  >;
}

function createRequestContext(initialValues: Record<string, unknown> = {}) {
  const values = new Map(Object.entries(initialValues));

  return {
    get: jest.fn((key: string) => values.get(key)),
    set: jest.fn((key: string, value: unknown) => {
      values.set(key, value);
    }),
  };
}

type FirecrawlExecuteContext = Parameters<
  NonNullable<
    ReturnType<typeof buildFirecrawlTools>["firecrawl_search"]["execute"]
  >
>[1];

async function executeTool(
  toolName: (typeof FIRECRAWL_TOOL_NAMES)[number],
  options: Parameters<typeof buildFirecrawlTools>[0],
  input: Record<string, unknown> = {},
  context?: FirecrawlExecuteContext
) {
  const tools = buildFirecrawlTools(options);
  const execute = tools[toolName].execute;

  if (!execute) {
    throw new Error(`Tool ${toolName} has no execute function`);
  }

  return execute(
    input,
    context ?? ({} as Parameters<NonNullable<typeof execute>>[1])
  );
}

describe("Firecrawl web search tools", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "info").mockImplementation(() => undefined);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("exposes only the stream-safe Firecrawl tools", () => {
    expect(Object.keys(buildFirecrawlTools()).sort()).toEqual(
      [...FIRECRAWL_TOOL_NAMES].sort()
    );
  });

  it("describes search as the default for simple current facts", () => {
    const tools = buildFirecrawlTools();

    expect(tools.firecrawl_search.description).toContain("perguntas simples");
    expect(tools.firecrawl_extract.inputSchema).toHaveProperty("~standard");
  });

  it("builds the hosted MCP URL with the API key when no override is configured", () => {
    const config = __private__.resolveFirecrawlConfig({
      NODE_ENV: "test",
      FIRECRAWL_API_KEY: "test-firecrawl-key",
    } as NodeJS.ProcessEnv);

    expect(config.url.toString()).toBe(
      "https://mcp.firecrawl.dev/test-firecrawl-key/v2/mcp"
    );
    expect(config.useAuthorizationHeader).toBe(false);
  });

  it("keeps explicit MCP URLs compatible with bearer-header deployments", () => {
    const config = __private__.resolveFirecrawlConfig(env);

    expect(config.url.toString()).toBe("https://mcp.firecrawl.dev/v2/mcp");
    expect(config.useAuthorizationHeader).toBe(true);
  });

  it("normalizes common model input aliases before calling MCP", () => {
    expect(
      __private__.normalizeFirecrawlInput("firecrawl_extract", {
        url: "https://www.bcb.gov.br/",
        prompt: "Extraia a Selic",
      })
    ).toEqual({
      urls: ["https://www.bcb.gov.br/"],
      prompt: "Extraia a Selic",
    });
    expect(
      __private__.normalizeFirecrawlInput("firecrawl_search", {
        q: "taxa selic",
        limit: 3,
      })
    ).toEqual({
      query: "taxa selic",
      limit: 3,
    });
    expect(
      __private__.normalizeFirecrawlInput("firecrawl_search", {
        query: "taxa selic atual",
        q: "taxa selic atual",
        limit: 1,
      })
    ).toEqual({
      query: "taxa selic atual",
      limit: 1,
    });
    expect(
      __private__.normalizeFirecrawlInput("firecrawl_extract", {
        urls: ["https://www.bcb.gov.br/"],
        url: "https://www.bcb.gov.br/",
        prompt: "Extraia a Selic",
      })
    ).toEqual({
      urls: ["https://www.bcb.gov.br/"],
      prompt: "Extraia a Selic",
    });
    expect(
      __private__.normalizeFirecrawlInput("firecrawl_search", {
        query: "   ",
      })
    ).toEqual({});
    expect(
      __private__.normalizeFirecrawlInput("firecrawl_search", {
        query: "  ",
        q: "selic",
      })
    ).toEqual({
      query: "selic",
    });
    expect(
      __private__.normalizeFirecrawlInput("firecrawl_search", {
        q: "  ",
        limit: 3,
      })
    ).toEqual({
      limit: 3,
    });
    expect(
      __private__.normalizeFirecrawlInput("firecrawl_extract", {
        url: "",
        prompt: "Extraia a Selic",
      })
    ).toEqual({
      prompt: "Extraia a Selic",
    });
    expect(
      __private__.normalizeFirecrawlInput("firecrawl_extract", {
        url: 123,
        prompt: "Extraia a Selic",
      })
    ).toEqual({
      prompt: "Extraia a Selic",
    });
  });

  it("rejects Firecrawl inputs that exceed public-web guardrails", async () => {
    const allowedTools = createAllowedToolMocks();

    const longQueryResult = await executeTool(
      "firecrawl_search",
      {
        clientFactory: createClientFactory(createToolsets(allowedTools)),
        env,
      },
      {
        query: "a".repeat(__private__.FIRECRAWL_QUERY_MAX_LENGTH + 1),
      }
    );

    expect(longQueryResult).toMatchObject({
      error: true,
      message: expect.stringContaining(
        `at most ${__private__.FIRECRAWL_QUERY_MAX_LENGTH} character(s)`
      ),
    });

    const privateDataResult = await executeTool(
      "firecrawl_search",
      {
        clientFactory: createClientFactory(createToolsets(allowedTools)),
        env,
      },
      {
        query: "pesquise na web por minhas transações do cartão",
      }
    );

    expect(privateDataResult).toMatchObject({
      ok: false,
      toolName: "firecrawl_search",
      failure: {
        code: "mcp_input_rejected" satisfies FirecrawlToolErrorCode,
      },
    });
    expect(allowedTools.firecrawl_search.execute).not.toHaveBeenCalled();
  });

  it("logs cumulative per-turn Firecrawl observability without changing output", async () => {
    const allowedTools = createAllowedToolMocks();
    const requestContext = createRequestContext({
      [__private__.FIRECRAWL_TURN_OBSERVABILITY_CONTEXT_KEYS.startedAtMs]: 1000,
      [__private__.FIRECRAWL_TURN_OBSERVABILITY_CONTEXT_KEYS.streamWindowMs]:
        1000,
    });
    let now = 1000;
    jest.spyOn(Date, "now").mockImplementation(() => now);
    allowedTools.firecrawl_search.execute.mockImplementation(async () => {
      now += 100;
      return { ok: true, source: "search" };
    });
    allowedTools.firecrawl_scrape.execute.mockImplementation(async () => {
      now += 750;
      return { ok: true, source: "scrape" };
    });
    const options = {
      clientFactory: createClientFactory(createToolsets(allowedTools)),
      env,
    };
    const context = {
      requestContext,
    } as unknown as FirecrawlExecuteContext;

    await expect(
      executeTool("firecrawl_search", options, { query: "taxa selic" }, context)
    ).resolves.toMatchObject({ ok: true, toolName: "firecrawl_search" });
    await expect(
      executeTool(
        "firecrawl_scrape",
        options,
        { url: "https://www.bcb.gov.br/" },
        context
      )
    ).resolves.toMatchObject({ ok: true, toolName: "firecrawl_scrape" });

    expect(console.info).toHaveBeenCalledWith(
      "[teller-agent][firecrawl] tool_observed",
      expect.objectContaining({
        callCount: 1,
        durationMs: 100,
        failureCount: 0,
        streamWindowApproaching: false,
        timedOut: false,
        timeoutCount: 0,
        toolName: "firecrawl_search",
        toolsUsed: ["firecrawl_search"],
        totalDurationMs: 100,
      })
    );
    expect(console.warn).toHaveBeenCalledWith(
      "[teller-agent][firecrawl] tool_observed",
      expect.objectContaining({
        callCount: 2,
        durationMs: 750,
        elapsedSinceTurnStartMs: 850,
        streamWindowApproaching: true,
        toolCounts: {
          firecrawl_search: 1,
          firecrawl_scrape: 1,
        },
        toolName: "firecrawl_scrape",
        toolsUsed: ["firecrawl_search", "firecrawl_scrape"],
        totalDurationMs: 850,
      })
    );
  });

  it("logs Firecrawl failures and timeouts in per-turn observability", async () => {
    const allowedTools = createAllowedToolMocks();
    const requestContext = createRequestContext({
      [__private__.FIRECRAWL_TURN_OBSERVABILITY_CONTEXT_KEYS.startedAtMs]: 2000,
      [__private__.FIRECRAWL_TURN_OBSERVABILITY_CONTEXT_KEYS.streamWindowMs]:
        300000,
    });
    let now = 2000;
    jest.spyOn(Date, "now").mockImplementation(() => now);
    allowedTools.firecrawl_search.execute.mockImplementation(async () => {
      now += 30000;
      throw new Error("request timed out");
    });

    const result = await executeTool(
      "firecrawl_search",
      {
        clientFactory: createClientFactory(createToolsets(allowedTools)),
        env,
      },
      { query: "taxa selic" },
      {
        requestContext,
      } as unknown as FirecrawlExecuteContext
    );

    expect(result).toMatchObject({
      ok: false,
      toolName: "firecrawl_search",
      failure: {
        code: "mcp_timeout" satisfies FirecrawlToolErrorCode,
        timedOut: true,
      },
    });
    expect(console.warn).toHaveBeenCalledWith(
      "[teller-agent][firecrawl] tool_observed",
      expect.objectContaining({
        callCount: 1,
        durationMs: 30000,
        failureCode: "mcp_timeout",
        failureCount: 1,
        timedOut: true,
        timeoutCount: 1,
        toolName: "firecrawl_search",
      })
    );
  });

  it("filters out extra MCP tools during discovery", async () => {
    const allowedTools = createAllowedToolMocks();
    const clientFactory = createClientFactory(
      createToolsets({
        ...allowedTools,
        firecrawl_crawl: { execute: jest.fn() },
      })
    );

    const discoveredTools = await discoverFirecrawlTools({
      clientFactory,
      env,
    });

    expect(Object.keys(discoveredTools).sort()).toEqual(
      [...FIRECRAWL_TOOL_NAMES].sort()
    );
    expect(discoveredTools).not.toHaveProperty("firecrawl_crawl");
  });

  it("relaxes Firecrawl MCP input schemas before execution", async () => {
    const allowedTools = createAllowedToolMocks();
    const discoveredTools = await discoverFirecrawlTools({
      clientFactory: createClientFactory(createToolsets(allowedTools)),
      env,
    });

    expect(discoveredTools.firecrawl_search).not.toBe(
      allowedTools.firecrawl_search
    );
    expect(allowedTools.firecrawl_search.inputSchema).toEqual({
      "~standard": {
        vendor: "json-schema",
        version: 1,
      },
    });
    expect(discoveredTools.firecrawl_search?.inputSchema).not.toEqual({
      "~standard": {
        vendor: "json-schema",
        version: 1,
      },
    });
    expect(discoveredTools.firecrawl_search?.inputSchema).toHaveProperty(
      "~standard"
    );
  });

  it("classifies rate limit and timeout execution failures", () => {
    expect(
      __private__.classifyExecutionError(
        new Error("429 rate limit"),
        "firecrawl_search"
      ).code
    ).toBe("mcp_rate_limited");
    expect(
      __private__.classifyExecutionError(
        new Error("request timed out"),
        "firecrawl_scrape"
      ).code
    ).toBe("mcp_timeout");
  });

  it("returns safe failure when discovery returns no tools", async () => {
    const clientFactory = createClientFactory(createToolsets({}));

    const result = await executeTool(
      "firecrawl_search",
      {
        clientFactory,
        env,
      },
      {
        query: "taxa selic",
      }
    );

    expect(result).toMatchObject({
      ok: false,
      toolName: "firecrawl_search",
      failure: {
        code: "mcp_tool_unavailable" satisfies FirecrawlToolErrorCode,
      },
    });
  });

  it("returns safe failure when MCP returns an error envelope", async () => {
    const allowedTools = createAllowedToolMocks();
    allowedTools.firecrawl_search.execute.mockResolvedValueOnce({
      error: true,
      message:
        'Tool input validation failed: no schema with key or ref "https://json-schema.org/draft/2020-12/schema"',
      validationErrors: {
        errors: [
          'Schema validation error: no schema with key or ref "https://json-schema.org/draft/2020-12/schema"',
        ],
      },
    });

    const result = await executeTool(
      "firecrawl_search",
      {
        clientFactory: createClientFactory(createToolsets(allowedTools)),
        env,
      },
      {
        query: "taxa selic",
      }
    );

    expect(result).toMatchObject({
      ok: false,
      toolName: "firecrawl_search",
      failure: {
        code: "mcp_execution_failed" satisfies FirecrawlToolErrorCode,
      },
    });
    expect(captureServerException).toHaveBeenCalledWith(
      expect.any(FirecrawlToolError),
      expect.objectContaining({
        feature: "teller-agent",
        source: "mastra-tool",
        sentry: expect.objectContaining({
          tags: expect.objectContaining({
            "api.failure_code": "mcp_execution_failed",
            "mastra.tool_id": "firecrawl_search",
          }),
        }),
      })
    );
  });
});
