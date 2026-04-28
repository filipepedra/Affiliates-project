/** @jest-environment node */

import {
  buildFirecrawlTools,
  discoverFirecrawlTools,
  FIRECRAWL_TOOL_NAMES,
  __private__,
  type FirecrawlToolErrorCode,
} from "./web-search";

jest.mock("@/lib/telemetry/server-exception", () => ({
  captureServerException: jest.fn(),
}));

const env = {
  NODE_ENV: "test",
  FIRECRAWL_API_KEY: "test-firecrawl-key",
  FIRECRAWL_MCP_URL: "https://mcp.firecrawl.dev/v2/mcp",
  FIRECRAWL_REQUEST_TIMEOUT_MS: "30000",
  FIRECRAWL_DEEP_RESEARCH_TIMEOUT_MS: "1000",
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

  it("exposes only the five allowed Firecrawl tools", () => {
    expect(Object.keys(buildFirecrawlTools()).sort()).toEqual(
      [...FIRECRAWL_TOOL_NAMES].sort()
    );
  });

  it("describes search as the default for simple current facts", () => {
    const tools = buildFirecrawlTools();

    expect(tools.firecrawl_search.description).toContain("perguntas simples");
    expect(tools.firecrawl_extract.inputSchema).toHaveProperty("~standard");
    expect(tools.firecrawl_agent.description).toContain(
      "nao use para consultas simples"
    );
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
      __private__.normalizeFirecrawlInput("firecrawl_agent_status", {
        jobId: "job-1",
      })
    ).toEqual({
      jobId: "job-1",
      id: "job-1",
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

    expect(discoveredTools.firecrawl_search).toBe(
      allowedTools.firecrawl_search
    );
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
  });

  it("firecrawl_agent completes after polling", async () => {
    const allowedTools = createAllowedToolMocks();
    allowedTools.firecrawl_agent.execute.mockResolvedValueOnce({
      id: "job-1",
      status: "processing",
    });
    allowedTools.firecrawl_agent_status.execute.mockResolvedValueOnce({
      id: "job-1",
      status: "completed",
      answer: "done",
    });

    const result = await executeTool("firecrawl_agent", {
      clientFactory: createClientFactory(createToolsets(allowedTools)),
      env,
      sleep: async () => undefined,
      now: () => 0,
      pollIntervalMs: 0,
    });

    expect(result).toMatchObject({
      ok: true,
      toolName: "firecrawl_agent",
      data: {
        status: "completed",
        answer: "done",
      },
    });
    expect(allowedTools.firecrawl_agent_status.execute).toHaveBeenCalledWith(
      { id: "job-1" },
      expect.objectContaining({
        requestContext: expect.any(Object),
      })
    );
  });

  it("firecrawl_agent handles MCP text envelopes when polling", async () => {
    const allowedTools = createAllowedToolMocks();
    allowedTools.firecrawl_agent.execute.mockResolvedValueOnce({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            success: true,
            id: "job-1",
          }),
        },
      ],
    });
    allowedTools.firecrawl_agent_status.execute.mockResolvedValueOnce({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            success: true,
            status: "completed",
            answer: "done",
          }),
        },
      ],
    });

    const result = await executeTool("firecrawl_agent", {
      clientFactory: createClientFactory(createToolsets(allowedTools)),
      env,
      sleep: async () => undefined,
      now: () => 0,
      pollIntervalMs: 0,
    });

    expect(result).toMatchObject({
      ok: true,
      toolName: "firecrawl_agent",
      data: {
        content: [
          {
            type: "text",
            text: expect.stringContaining('"status":"completed"'),
          },
        ],
      },
    });
    expect(allowedTools.firecrawl_agent_status.execute).toHaveBeenCalledWith(
      { id: "job-1" },
      expect.objectContaining({
        requestContext: expect.any(Object),
      })
    );
  });

  it("firecrawl_agent fails safely on failed status", async () => {
    const allowedTools = createAllowedToolMocks();
    allowedTools.firecrawl_agent.execute.mockResolvedValueOnce({
      id: "job-1",
      status: "processing",
    });
    allowedTools.firecrawl_agent_status.execute.mockResolvedValueOnce({
      id: "job-1",
      status: "failed",
    });

    const result = await executeTool("firecrawl_agent", {
      clientFactory: createClientFactory(createToolsets(allowedTools)),
      env,
      sleep: async () => undefined,
      now: () => 0,
      pollIntervalMs: 0,
    });

    expect(result).toMatchObject({
      ok: false,
      toolName: "firecrawl_agent",
      failure: {
        code: "firecrawl_agent_failed" satisfies FirecrawlToolErrorCode,
      },
    });
  });

  it("firecrawl_agent fails safely on timeout", async () => {
    const allowedTools = createAllowedToolMocks();
    const now = jest
      .fn()
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(2_000);
    allowedTools.firecrawl_agent.execute.mockResolvedValueOnce({
      id: "job-1",
      status: "processing",
    });
    allowedTools.firecrawl_agent_status.execute.mockResolvedValueOnce({
      id: "job-1",
      status: "processing",
    });

    const result = await executeTool("firecrawl_agent", {
      clientFactory: createClientFactory(createToolsets(allowedTools)),
      env: {
        ...env,
        FIRECRAWL_DEEP_RESEARCH_TIMEOUT_MS: "1",
      },
      sleep: async () => undefined,
      now,
      pollIntervalMs: 0,
    });

    expect(result).toMatchObject({
      ok: false,
      toolName: "firecrawl_agent",
      failure: {
        code: "firecrawl_agent_timeout" satisfies FirecrawlToolErrorCode,
        timedOut: true,
      },
    });
  });
});
