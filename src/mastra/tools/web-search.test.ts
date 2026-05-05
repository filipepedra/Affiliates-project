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

async function executeTool(
  toolName: (typeof FIRECRAWL_TOOL_NAMES)[number],
  options: Parameters<typeof buildFirecrawlTools>[0],
  input: Record<string, unknown> = {}
) {
  const tools = buildFirecrawlTools(options);
  const execute = tools[toolName].execute;

  if (!execute) {
    throw new Error(`Tool ${toolName} has no execute function`);
  }

  return execute(input, {} as Parameters<NonNullable<typeof execute>>[1]);
}

describe("Firecrawl web search tools", () => {
  beforeEach(() => {
    jest.clearAllMocks();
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
      q: "taxa selic",
      query: "taxa selic",
      limit: 3,
    });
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

  it("executes search through Firecrawl API when no MCP client override is provided", async () => {
    const fetchMock = jest.spyOn(global, "fetch").mockResolvedValueOnce({
      ok: true,
      json: jest.fn().mockResolvedValue({
        success: true,
        data: [{ title: "Selic", url: "https://www.bcb.gov.br/" }],
      }),
    } as unknown as Response);

    const result = await executeTool(
      "firecrawl_search",
      {
        env: {
          NODE_ENV: "test",
          FIRECRAWL_API_KEY: "test-firecrawl-key",
        } as NodeJS.ProcessEnv,
      },
      {
        q: "taxa selic",
        limit: 3,
      }
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.firecrawl.dev/v2/search",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer test-firecrawl-key",
        }),
        body: JSON.stringify({ query: "taxa selic", limit: 3 }),
      })
    );
    expect(result).toMatchObject({
      ok: true,
      toolName: "firecrawl_search",
      data: {
        success: true,
      },
    });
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
