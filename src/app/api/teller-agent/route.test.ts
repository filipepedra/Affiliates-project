/** @jest-environment node */

import { createUIMessageStreamResponse } from "ai";
import { NextResponse } from "next/server";
import { handleChatStream } from "@mastra/ai-sdk";
import { toAISdkMessages } from "@mastra/ai-sdk/ui";
import { GET, POST, maxDuration } from "./route";
import { POST as bootstrapPOST } from "./bootstrap/route";
import { POST as resolveThreadPOST } from "./threads/resolve/route";
import { GET as threadsGET, POST as threadsPOST } from "./threads/route";
import { POST as selectThreadPOST } from "./threads/[threadId]/select/route";
import { requireUser } from "@/lib/auth-helpers";
import { captureServerException } from "@/lib/telemetry/server-exception";

jest.mock("@mastra/ai-sdk", () => ({
  handleChatStream: jest.fn(),
}));

jest.mock("@mastra/ai-sdk/ui", () => ({
  toAISdkMessages: jest.fn(),
}));

jest.mock("ai", () => ({
  createUIMessageStreamResponse: jest.fn(),
}));

jest.mock("@/lib/auth-helpers", () => ({
  requireUser: jest.fn(),
}));

jest.mock("@/lib/telemetry/server-exception", () => ({
  captureServerException: jest.fn(),
}));

jest.mock("@/mastra", () => ({
  mastra: {
    getAgentById: jest.fn(),
  },
}));

const { mastra } = jest.requireMock("@/mastra") as {
  mastra: {
    getAgentById: jest.Mock;
  };
};

const userThread = {
  id: "thread-1",
  title: "Nova conversa",
  resourceId: "teller-agent-chat:user_local_123",
  createdAt: new Date("2026-04-24T12:00:00.000Z"),
  updatedAt: new Date("2026-04-24T12:00:00.000Z"),
  metadata: { active: true },
};
const threadOneBootstrapMessageId = "bootstrap:4b0a5fefc328e6b9257bc535";

async function waitForMockCallCount(mock: jest.Mock, count: number) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (mock.mock.calls.length >= count) {
      return;
    }

    await new Promise(resolve => setImmediate(resolve));
  }

  throw new Error(`Expected mock to be called ${count} times`);
}

function mockAuthenticatedUser() {
  (requireUser as jest.Mock).mockResolvedValue({
    channel: "web_session",
    user: {
      id: "user_local_123",
      clerkId: "user_clerk_123",
    },
  });
}

function mockThreadMemory() {
  mastra.getAgentById.mockReturnValue({
    getMemory: jest.fn().mockResolvedValue({
      getThreadById: jest.fn().mockResolvedValue(userThread),
      updateThread: jest.fn().mockResolvedValue(userThread),
    }),
  });
}

describe("/api/teller-agent", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (createUIMessageStreamResponse as jest.Mock).mockReturnValue(
      new Response("stream")
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("allows long enough chat streams for bounded external research", () => {
    expect(maxDuration).toBe(300);
  });

  it("returns 401 for unauthenticated POST requests", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      error: new NextResponse("Nao autorizado", { status: 401 }),
    });

    const response = await POST(
      new Request("http://localhost/api/teller-agent", {
        method: "POST",
        body: JSON.stringify({ messages: [] }),
      })
    );

    expect(response.status).toBe(401);
    expect(handleChatStream).not.toHaveBeenCalled();
  });

  it("returns 401 for authenticated identities without a local user on GET", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      error: new NextResponse("Nao autorizado", { status: 401 }),
    });

    const response = await GET(
      new Request("http://localhost/api/teller-agent", {
        method: "GET",
      })
    );

    expect(response.status).toBe(401);
    expect(mastra.getAgentById).not.toHaveBeenCalled();
  });

  it("wires authenticated requestContext into POST chat streaming", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
        name: "Thomas Machado",
      },
    });
    (handleChatStream as jest.Mock).mockResolvedValue("mock-stream");
    const getThreadById = jest.fn().mockResolvedValue(userThread);
    const updateThread = jest.fn().mockResolvedValue(userThread);
    mastra.getAgentById.mockReturnValue({
      getMemory: jest.fn().mockResolvedValue({ getThreadById, updateThread }),
    });

    const response = await POST(
      new Request("http://localhost/api/teller-agent", {
        method: "POST",
        body: JSON.stringify({
          threadId: "thread-1",
          messages: [{ role: "user", parts: [] }],
        }),
      })
    );

    await Promise.resolve();

    expect(response).toBeInstanceOf(Response);
    expect(handleChatStream).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: "teller-agent",
        params: expect.objectContaining({
          maxSteps: 20,
          memory: expect.objectContaining({
            thread: "thread-1",
            resource: "teller-agent-chat:user_local_123",
          }),
          providerOptions: {
            anthropic: {
              thinking: { type: "adaptive" },
              effort: "high",
            },
          },
          requestContext: expect.objectContaining({
            get: expect.any(Function),
          }),
        }),
      })
    );

    const streamParams = (handleChatStream as jest.Mock).mock.calls[0][0]
      .params;
    expect(streamParams).not.toHaveProperty("activeTools");

    const requestContext = streamParams.requestContext;
    expect(requestContext.get("userId")).toBe("user_local_123");
    expect(requestContext.get("clerkUserId")).toBe("user_clerk_123");
    expect(requestContext.get("authChannel")).toBe("web_session");
    expect(requestContext.get("firecrawlTurnStartedAtMs")).toEqual(
      expect.any(Number)
    );
    expect(requestContext.get("firecrawlStreamWindowMs")).toBe(
      maxDuration * 1000
    );
    expect(updateThread).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "thread-1",
        metadata: expect.objectContaining({
          active: true,
          lastUserMessageAt: expect.any(String),
        }),
      })
    );
    expect(updateThread.mock.invocationCallOrder[0]).toBeLessThan(
      (handleChatStream as jest.Mock).mock.invocationCallOrder[0]
    );
  });

  it.each([
    {
      label: "private prompt",
      messages: [
        {
          role: "user",
          parts: [
            {
              type: "text",
              text: "Quanto eu gastei em restaurantes neste mês?",
            },
          ],
        },
      ],
    },
    {
      label: "public prompt",
      messages: [
        {
          role: "user",
          parts: [{ type: "text", text: "Qual a Selic hoje?" }],
        },
      ],
    },
    {
      label: "deep research prompt",
      messages: [
        {
          role: "user",
          parts: [
            {
              type: "text",
              text: "Faça uma pesquisa profunda na web em múltiplas fontes sobre juros no Brasil",
            },
          ],
        },
      ],
    },
    {
      label: "follow-up prompt",
      messages: [
        {
          role: "user",
          parts: [{ type: "text", text: "Pesquise na web a Selic hoje" }],
        },
        {
          role: "assistant",
          parts: [{ type: "text", text: "Posso comparar com CDI." }],
        },
        {
          role: "user",
          parts: [{ type: "text", text: "Sim, compare" }],
        },
      ],
    },
  ])("does not restrict active tools for $label", async ({ messages }) => {
    jest.clearAllMocks();
    mockAuthenticatedUser();
    mockThreadMemory();
    (handleChatStream as jest.Mock).mockResolvedValue("mock-stream");

    await POST(
      new Request("http://localhost/api/teller-agent", {
        method: "POST",
        body: JSON.stringify({
          threadId: "thread-1",
          messages,
        }),
      })
    );

    const params = (handleChatStream as jest.Mock).mock.calls[0][0].params;

    expect(params.maxSteps).toBe(20);
    expect(params).not.toHaveProperty("activeTools");
  });

  it("disables build_chart after the first successful chart in a turn", async () => {
    mockAuthenticatedUser();
    mockThreadMemory();
    (handleChatStream as jest.Mock).mockResolvedValue("mock-stream");

    await POST(
      new Request("http://localhost/api/teller-agent", {
        method: "POST",
        body: JSON.stringify({
          threadId: "thread-1",
          messages: [
            { role: "user", parts: [{ type: "text", text: "grafico" }] },
          ],
        }),
      })
    );

    const params = (handleChatStream as jest.Mock).mock.calls[0][0].params;

    expect(params.prepareStep()).toBeUndefined();

    params.onStepFinish({
      toolResults: [
        {
          payload: {
            toolName: "build_chart",
            result: { type: "bar", periods: [] },
          },
        },
      ],
    });

    expect(params.prepareStep()).toEqual({
      activeTools: [
        "get_user_data",
        "firecrawl_search",
        "firecrawl_scrape",
        "firecrawl_extract",
      ],
    });
  });

  it("disables build_chart after repeated chart validation failures in a turn", async () => {
    mockAuthenticatedUser();
    mockThreadMemory();
    (handleChatStream as jest.Mock).mockResolvedValue("mock-stream");

    await POST(
      new Request("http://localhost/api/teller-agent", {
        method: "POST",
        body: JSON.stringify({
          threadId: "thread-1",
          messages: [
            { role: "user", parts: [{ type: "text", text: "grafico" }] },
          ],
        }),
      })
    );

    const params = (handleChatStream as jest.Mock).mock.calls[0][0].params;

    params.onStepFinish({
      toolResults: [
        {
          payload: {
            toolName: "build_chart",
            result: { error: true, message: "periods: Required" },
          },
        },
      ],
    });
    expect(params.prepareStep()).toBeUndefined();

    params.onStepFinish({
      toolResults: [
        {
          payload: {
            toolName: "build_chart",
            result: { error: true, message: "series: Required" },
          },
        },
      ],
    });

    expect(params.prepareStep()).toEqual({
      activeTools: [
        "get_user_data",
        "firecrawl_search",
        "firecrawl_scrape",
        "firecrawl_extract",
      ],
    });
  });

  it("allowlists only message params in POST chat streaming", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
        name: "Thomas",
      },
    });
    (handleChatStream as jest.Mock).mockResolvedValue("mock-stream");
    mastra.getAgentById.mockReturnValue({
      getMemory: jest.fn().mockResolvedValue({
        getThreadById: jest.fn().mockResolvedValue(userThread),
        updateThread: jest.fn().mockResolvedValue(userThread),
      }),
    });

    await POST(
      new Request("http://localhost/api/teller-agent", {
        method: "POST",
        body: JSON.stringify({
          threadId: "thread-1",
          messages: [{ role: "user", parts: [] }],
          model: "attacker-model",
          systemPrompt: "override",
          memory: {
            thread: "attacker-thread",
          },
        }),
      })
    );

    const params = (handleChatStream as jest.Mock).mock.calls[0][0].params;

    expect(params.messages).toEqual([{ role: "user", parts: [] }]);
    expect(params.memory).toEqual({
      thread: "thread-1",
      resource: "teller-agent-chat:user_local_123",
    });
    expect(params.model).toBeUndefined();
    expect(params.systemPrompt).toBeUndefined();
  });

  it("sends only the latest user message to Mastra and relies on scoped memory for history", async () => {
    mockAuthenticatedUser();
    mockThreadMemory();
    (handleChatStream as jest.Mock).mockResolvedValue("mock-stream");

    await POST(
      new Request("http://localhost/api/teller-agent", {
        method: "POST",
        body: JSON.stringify({
          threadId: "thread-1",
          messages: [
            {
              role: "user",
              parts: [{ type: "text", text: "historico antigo" }],
            },
            {
              role: "assistant",
              parts: [{ type: "text", text: "resposta antiga longa" }],
            },
            {
              role: "user",
              parts: [{ type: "text", text: "pergunta atual" }],
            },
          ],
        }),
      })
    );

    const params = (handleChatStream as jest.Mock).mock.calls[0][0].params;

    expect(params.messages).toEqual([
      {
        role: "user",
        parts: [{ type: "text", text: "pergunta atual" }],
      },
    ]);
    expect(params.memory).toEqual({
      thread: "thread-1",
      resource: "teller-agent-chat:user_local_123",
    });
  });

  it("recalls prior authenticated messages on GET with user-scoped memory ids", async () => {
    const recall = jest.fn().mockResolvedValue({
      messages: [{ id: "m1", role: "assistant" }],
    });
    const getMemory = jest.fn().mockResolvedValue({
      getThreadById: jest.fn().mockResolvedValue(userThread),
      recall,
    });

    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
        name: "Thomas",
      },
    });
    mastra.getAgentById.mockReturnValue({
      getMemory,
    });
    (toAISdkMessages as jest.Mock).mockReturnValue([
      { id: "ui-1", role: "assistant" },
    ]);

    const response = await GET(
      new Request("http://localhost/api/teller-agent?threadId=thread-1", {
        method: "GET",
      })
    );
    const payload = await response.json();

    expect(recall).toHaveBeenCalledWith({
      threadId: "thread-1",
      resourceId: "teller-agent-chat:user_local_123",
    });
    expect(getMemory).toHaveBeenCalledWith({
      requestContext: expect.objectContaining({
        get: expect.any(Function),
      }),
    });
    const requestContext = getMemory.mock.calls[0][0].requestContext;
    expect(requestContext.get("userId")).toBe("user_local_123");
    expect(requestContext.get("clerkUserId")).toBe("user_clerk_123");
    expect(requestContext.get("authChannel")).toBe("web_session");
    expect(payload).toEqual([{ id: "ui-1", role: "assistant" }]);
  });

  it("normalizes serialized v2 message content before returning history", async () => {
    const recall = jest.fn().mockResolvedValue({
      messages: [
        {
          id: "m-legacy",
          role: "user",
          type: "v2",
          content:
            '{"format":2,"parts":[{"type":"text","text":"mensagem antiga"}]}',
        },
      ],
    });

    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
        name: "Thomas",
      },
    });
    mastra.getAgentById.mockReturnValue({
      getMemory: jest.fn().mockResolvedValue({
        getThreadById: jest.fn().mockResolvedValue(userThread),
        recall,
      }),
    });
    (toAISdkMessages as jest.Mock).mockReturnValue([
      { id: "ui-legacy", role: "user" },
    ]);

    const response = await GET(
      new Request("http://localhost/api/teller-agent?threadId=thread-1", {
        method: "GET",
      })
    );
    const payload = await response.json();

    expect(payload).toEqual([{ id: "ui-legacy", role: "user" }]);
    expect(toAISdkMessages).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          id: "m-legacy",
          content: {
            format: 2,
            parts: [{ type: "text", text: "mensagem antiga" }],
          },
        }),
      ],
      { version: "v6" }
    );
  });

  it("returns 500 on GET when the configured agent cannot be resolved", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
      },
    });
    mastra.getAgentById.mockReturnValue(undefined);

    const response = await GET(
      new Request("http://localhost/api/teller-agent?threadId=thread-1", {
        method: "GET",
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload).toEqual({
      success: false,
      error: "Não consegui carregar o Teller Agent agora.",
    });
  });

  it("returns an empty message list when recall reports no previous history", async () => {
    const recall = jest
      .fn()
      .mockRejectedValue(new Error("No previous messages found"));

    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
      },
    });
    mastra.getAgentById.mockReturnValue({
      getMemory: jest.fn().mockResolvedValue({
        getThreadById: jest.fn().mockResolvedValue(userThread),
        recall,
      }),
    });
    (toAISdkMessages as jest.Mock).mockReturnValue([]);

    const response = await GET(
      new Request("http://localhost/api/teller-agent?threadId=thread-1", {
        method: "GET",
      })
    );
    const payload = await response.json();

    expect(payload).toEqual([]);
    expect(captureServerException).not.toHaveBeenCalled();
  });

  it("returns an empty message list when recall reports a missing thread", async () => {
    const recall = jest
      .fn()
      .mockRejectedValue(
        new Error("No thread found with id teller-agent:user_local_123")
      );

    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
      },
    });
    mastra.getAgentById.mockReturnValue({
      getMemory: jest.fn().mockResolvedValue({
        getThreadById: jest.fn().mockResolvedValue(userThread),
        recall,
      }),
    });
    (toAISdkMessages as jest.Mock).mockReturnValue([]);

    const response = await GET(
      new Request("http://localhost/api/teller-agent?threadId=thread-1", {
        method: "GET",
      })
    );
    const payload = await response.json();

    expect(payload).toEqual([]);
    expect(captureServerException).not.toHaveBeenCalled();
  });

  it("reports POST route failures through the central server exception helper", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
      },
    });
    (handleChatStream as jest.Mock).mockRejectedValue(
      new Error("stream failed")
    );
    mastra.getAgentById.mockReturnValue({
      getMemory: jest.fn().mockResolvedValue({
        getThreadById: jest.fn().mockResolvedValue(userThread),
        updateThread: jest.fn(),
      }),
    });

    const response = await POST(
      new Request("http://localhost/api/teller-agent", {
        method: "POST",
        body: JSON.stringify({
          threadId: "thread-1",
          messages: [{ role: "user", parts: [] }],
        }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload).toEqual({
      success: false,
      error: "Não consegui processar a conversa do Teller Agent agora.",
    });
    expect(captureServerException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        source: "api-route",
        feature: "teller-agent",
        route: "teller-agent",
        functionName: "POST",
        userId: "user_local_123",
      })
    );
  });

  it("returns existing history from bootstrap when the thread is no longer empty", async () => {
    const recall = jest
      .fn()
      .mockResolvedValueOnce({ messages: [] })
      .mockResolvedValueOnce({
        messages: [{ id: "m-existing", role: "assistant" }],
      });
    const generate = jest.fn().mockResolvedValue({
      text: "Oi! Como posso ajudar hoje?",
    });
    const saveMessages = jest.fn();
    const getThreadById = jest.fn().mockResolvedValue(userThread);

    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
        name: "Thomas",
      },
    });
    mastra.getAgentById.mockReturnValue({
      generate,
      getMemory: jest.fn().mockResolvedValue({
        getThreadById,
        recall,
        saveMessages,
      }),
    });
    (toAISdkMessages as jest.Mock).mockReturnValue([
      { id: "ui-existing", role: "assistant" },
    ]);

    const response = await bootstrapPOST(
      new Request("http://localhost/api/teller-agent/bootstrap", {
        method: "POST",
        body: JSON.stringify({ threadId: "thread-1" }),
      })
    );
    const payload = await response.json();

    expect(generate).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        toolChoice: "none",
        memory: {
          thread: "thread-1",
          resource: "teller-agent-chat:user_local_123",
          options: {
            lastMessages: false,
            readOnly: true,
          },
        },
      })
    );
    expect(saveMessages).not.toHaveBeenCalled();
    expect(payload).toEqual([{ id: "ui-existing", role: "assistant" }]);
  });

  it("skips bootstrap generation when history already exists before generate", async () => {
    const recalledMessages = [{ id: "m-existing", role: "assistant" }];
    const recall = jest.fn().mockResolvedValue({
      messages: recalledMessages,
    });
    const generate = jest.fn();
    const saveMessages = jest.fn();
    const getThreadById = jest.fn().mockResolvedValue(userThread);

    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
        name: "Thomas",
      },
    });
    mastra.getAgentById.mockReturnValue({
      generate,
      getMemory: jest.fn().mockResolvedValue({
        getThreadById,
        recall,
        saveMessages,
      }),
    });
    (toAISdkMessages as jest.Mock).mockReturnValue([
      { id: "ui-existing", role: "assistant" },
    ]);

    const response = await bootstrapPOST(
      new Request("http://localhost/api/teller-agent/bootstrap", {
        method: "POST",
        body: JSON.stringify({ threadId: "thread-1" }),
      })
    );
    const payload = await response.json();

    expect(generate).not.toHaveBeenCalled();
    expect(saveMessages).not.toHaveBeenCalled();
    expect(payload).toEqual([{ id: "ui-existing", role: "assistant" }]);
  });

  it("persists only one assistant greeting for an empty thread", async () => {
    const persistedBootstrapMessage = {
      id: threadOneBootstrapMessageId,
      role: "assistant",
      content: {
        format: 2,
        content: "Oi! Estou aqui para te ajudar.",
      },
      threadId: "thread-1",
      resourceId: "teller-agent-chat:user_local_123",
      createdAt: new Date("2026-04-24T12:00:00.000Z"),
      type: "v2",
    };
    const recall = jest
      .fn()
      .mockResolvedValueOnce({ messages: [] })
      .mockResolvedValueOnce({ messages: [] })
      .mockResolvedValueOnce({ messages: [persistedBootstrapMessage] });
    const generate = jest.fn().mockResolvedValue({
      text: "Oi! Estou aqui para te ajudar.",
    });
    const saveMessages = jest.fn().mockResolvedValue({
      messages: [],
    });
    const getThreadById = jest.fn().mockResolvedValue(userThread);

    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
        name: "Thomas",
      },
    });
    mastra.getAgentById.mockReturnValue({
      generate,
      getMemory: jest.fn().mockResolvedValue({
        getThreadById,
        recall,
        saveMessages,
      }),
    });
    (toAISdkMessages as jest.Mock).mockReturnValue([
      { id: "ui-bootstrap", role: "assistant" },
    ]);

    const response = await bootstrapPOST(
      new Request("http://localhost/api/teller-agent/bootstrap", {
        method: "POST",
        body: JSON.stringify({ threadId: "thread-1" }),
      })
    );
    const payload = await response.json();

    expect(getThreadById).toHaveBeenCalledWith({
      threadId: "thread-1",
    });
    expect(generate).toHaveBeenCalledWith(
      expect.stringContaining('"Thomas"'),
      expect.objectContaining({
        providerOptions: {
          anthropic: {
            thinking: { type: "adaptive" },
            effort: "low",
          },
        },
        memory: {
          thread: "thread-1",
          resource: "teller-agent-chat:user_local_123",
          options: {
            lastMessages: false,
            readOnly: true,
          },
        },
      })
    );
    expect(saveMessages).toHaveBeenCalledWith({
      messages: [
        expect.objectContaining({
          id: expect.stringMatching(/^bootstrap:/),
          role: "assistant",
          threadId: "thread-1",
          resourceId: "teller-agent-chat:user_local_123",
          content: expect.objectContaining({
            format: 2,
            content: "Oi! Estou aqui para te ajudar.",
          }),
        }),
      ],
    });
    expect(recall).toHaveBeenCalledTimes(3);
    expect(payload).toEqual([{ id: "ui-bootstrap", role: "assistant" }]);
  });

  it("reconciles concurrent bootstrap saves to the persisted greeting", async () => {
    const persistedBootstrapMessage = {
      id: threadOneBootstrapMessageId,
      role: "assistant",
      content: {
        format: 2,
        content: "Oi! Sou a saudação local A.",
      },
      threadId: "thread-1",
      resourceId: "teller-agent-chat:user_local_123",
      createdAt: new Date("2026-04-24T12:00:00.000Z"),
      type: "v2",
    };
    const recallResolvers: Array<
      (value: { messages: (typeof persistedBootstrapMessage)[] }) => void
    > = [];
    const recall = jest.fn(
      () =>
        new Promise<{ messages: (typeof persistedBootstrapMessage)[] }>(
          resolve => {
            recallResolvers.push(resolve);
          }
        )
    );
    const generate = jest
      .fn()
      .mockResolvedValueOnce({
        text: "Oi! Sou a saudação local A.",
      })
      .mockResolvedValueOnce({
        text: "Oi! Sou a saudação local B.",
      });
    const saveMessages = jest.fn().mockResolvedValue({
      messages: [],
    });
    const infoSpy = jest.spyOn(console, "info").mockImplementation();

    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
        name: "Thomas",
      },
    });
    mastra.getAgentById.mockReturnValue({
      generate,
      getMemory: jest.fn().mockResolvedValue({
        getThreadById: jest.fn().mockResolvedValue(userThread),
        recall,
        saveMessages,
      }),
    });
    (toAISdkMessages as jest.Mock).mockImplementation(messages =>
      messages.map(
        (message: { id: string; role: string; content?: unknown }) => ({
          id: message.id,
          role: message.role,
          content: message.content,
        })
      )
    );

    const firstResponsePromise = bootstrapPOST(
      new Request("http://localhost/api/teller-agent/bootstrap", {
        method: "POST",
        body: JSON.stringify({ threadId: "thread-1" }),
      })
    );
    const secondResponsePromise = bootstrapPOST(
      new Request("http://localhost/api/teller-agent/bootstrap", {
        method: "POST",
        body: JSON.stringify({ threadId: "thread-1" }),
      })
    );

    await waitForMockCallCount(recall, 2);
    recallResolvers[0]({ messages: [] });
    recallResolvers[1]({ messages: [] });

    await waitForMockCallCount(recall, 4);
    recallResolvers[2]({ messages: [] });
    recallResolvers[3]({ messages: [] });

    await waitForMockCallCount(recall, 6);
    recallResolvers[4]({ messages: [persistedBootstrapMessage] });
    recallResolvers[5]({ messages: [persistedBootstrapMessage] });

    const [firstResponse, secondResponse] = await Promise.all([
      firstResponsePromise,
      secondResponsePromise,
    ]);

    await expect(firstResponse.json()).resolves.toEqual([
      {
        id: threadOneBootstrapMessageId,
        role: "assistant",
        content: persistedBootstrapMessage.content,
      },
    ]);
    await expect(secondResponse.json()).resolves.toEqual([
      {
        id: threadOneBootstrapMessageId,
        role: "assistant",
        content: persistedBootstrapMessage.content,
      },
    ]);
    expect(saveMessages).toHaveBeenCalledTimes(2);
    expect(saveMessages).toHaveBeenNthCalledWith(1, {
      messages: [
        expect.objectContaining({
          content: expect.objectContaining({
            content: "Oi! Sou a saudação local A.",
          }),
        }),
      ],
    });
    expect(saveMessages).toHaveBeenNthCalledWith(2, {
      messages: [
        expect.objectContaining({
          content: expect.objectContaining({
            content: "Oi! Sou a saudação local B.",
          }),
        }),
      ],
    });
    expect(toAISdkMessages).toHaveBeenCalledWith(
      [persistedBootstrapMessage],
      expect.any(Object)
    );
    expect(infoSpy).toHaveBeenCalledWith(
      "[teller-agent][bootstrap]",
      expect.objectContaining({
        event: "bootstrap_race_reconciled",
        reason: "recall_after_persist_content_changed",
      })
    );
  });

  it("returns 500 and reports telemetry when bootstrap save cannot be recalled", async () => {
    const recall = jest
      .fn()
      .mockResolvedValueOnce({ messages: [] })
      .mockResolvedValueOnce({ messages: [] })
      .mockResolvedValueOnce({ messages: [] });
    const generate = jest.fn().mockResolvedValue({
      text: "Oi! Estou aqui para te ajudar.",
    });
    const saveMessages = jest.fn().mockResolvedValue({
      messages: [],
    });
    const errorSpy = jest.spyOn(console, "error").mockImplementation();

    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
      },
    });
    mastra.getAgentById.mockReturnValue({
      generate,
      getMemory: jest.fn().mockResolvedValue({
        recall,
        getThreadById: jest.fn().mockResolvedValue(userThread),
        saveMessages,
      }),
    });

    const response = await bootstrapPOST(
      new Request("http://localhost/api/teller-agent/bootstrap", {
        method: "POST",
        body: JSON.stringify({ threadId: "thread-1" }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload).toEqual({
      success: false,
      error: "Não consegui iniciar a conversa com a Teller agora.",
    });
    expect(errorSpy).toHaveBeenCalledWith(
      "[teller-agent][bootstrap]",
      expect.objectContaining({
        event: "bootstrap_duplicate_unresolved",
        recalledMessageCount: 0,
      })
    );
    expect(captureServerException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        route: "teller-agent/bootstrap",
        functionName: "POST",
        userId: "user_local_123",
        sentry: expect.objectContaining({
          tags: expect.objectContaining({
            "api.failure_code": "route_bootstrap_failure",
          }),
        }),
      })
    );
  });

  it("returns 500 and reports telemetry when bootstrap generation fails", async () => {
    const recall = jest.fn().mockResolvedValue({ messages: [] });
    const generate = jest
      .fn()
      .mockRejectedValue(new Error("model unavailable"));

    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
      },
    });
    mastra.getAgentById.mockReturnValue({
      generate,
      getMemory: jest.fn().mockResolvedValue({
        recall,
        getThreadById: jest.fn().mockResolvedValue(userThread),
        saveMessages: jest.fn(),
      }),
    });

    const response = await bootstrapPOST(
      new Request("http://localhost/api/teller-agent/bootstrap", {
        method: "POST",
        body: JSON.stringify({ threadId: "thread-1" }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload).toEqual({
      success: false,
      error: "Não consegui iniciar a conversa com a Teller agora.",
    });
    expect(captureServerException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        route: "teller-agent/bootstrap",
        functionName: "POST",
        userId: "user_local_123",
        sentry: expect.objectContaining({
          tags: expect.objectContaining({
            "api.failure_code": "route_bootstrap_failure",
          }),
        }),
      })
    );
  });

  it("returns 403 when bootstrap targets a foreign or missing thread", async () => {
    const recall = jest
      .fn()
      .mockResolvedValueOnce({ messages: [] })
      .mockResolvedValueOnce({ messages: [] });
    const generate = jest.fn().mockResolvedValue({
      text: "Oi! Estou aqui para te ajudar.",
    });
    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
      },
    });
    mastra.getAgentById.mockReturnValue({
      generate,
      getMemory: jest.fn().mockResolvedValue({
        recall,
        getThreadById: jest.fn().mockResolvedValue(null),
        saveMessages: jest.fn(),
      }),
    });

    const response = await bootstrapPOST(
      new Request("http://localhost/api/teller-agent/bootstrap", {
        method: "POST",
        body: JSON.stringify({ threadId: "foreign-thread" }),
      })
    );

    expect(response.status).toBe(403);
    expect(captureServerException).not.toHaveBeenCalled();
  });

  it("returns 500 and reports telemetry when bootstrap persistence fails", async () => {
    const recall = jest
      .fn()
      .mockResolvedValueOnce({ messages: [] })
      .mockResolvedValueOnce({ messages: [] });
    const generate = jest.fn().mockResolvedValue({
      text: "Oi! Estou aqui para te ajudar.",
    });
    const saveMessages = jest.fn().mockRejectedValue(new Error("save failed"));

    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
      },
    });
    mastra.getAgentById.mockReturnValue({
      generate,
      getMemory: jest.fn().mockResolvedValue({
        recall,
        getThreadById: jest.fn().mockResolvedValue(userThread),
        saveMessages,
      }),
    });

    const response = await bootstrapPOST(
      new Request("http://localhost/api/teller-agent/bootstrap", {
        method: "POST",
        body: JSON.stringify({ threadId: "thread-1" }),
      })
    );

    expect(response.status).toBe(500);
    expect(captureServerException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        sentry: expect.objectContaining({
          tags: expect.objectContaining({
            "api.failure_code": "route_bootstrap_failure",
          }),
        }),
      })
    );
  });

  it("rejects POST chat when threadId is missing", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
      },
    });

    const response = await POST(
      new Request("http://localhost/api/teller-agent", {
        method: "POST",
        body: JSON.stringify({ messages: [{ role: "user", parts: [] }] }),
      })
    );

    expect(response.status).toBe(400);
    expect(handleChatStream).not.toHaveBeenCalled();
  });

  it("rejects malformed POST chat payloads before streaming", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
      },
    });

    const response = await POST(
      new Request("http://localhost/api/teller-agent", {
        method: "POST",
        body: JSON.stringify({ threadId: "thread-1", messages: "not-array" }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload).toEqual({
      success: false,
      error: "Não consegui entender a mensagem enviada para a Teller.",
    });
    expect(handleChatStream).not.toHaveBeenCalled();
  });

  it("rejects POST chat when threadId belongs to another resource", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
      },
    });
    mastra.getAgentById.mockReturnValue({
      getMemory: jest.fn().mockResolvedValue({
        getThreadById: jest.fn().mockResolvedValue({
          ...userThread,
          resourceId: "teller-agent-chat:other-user",
        }),
      }),
    });

    const response = await POST(
      new Request("http://localhost/api/teller-agent", {
        method: "POST",
        body: JSON.stringify({
          threadId: "foreign-thread",
          messages: [{ role: "user", parts: [] }],
        }),
      })
    );

    expect(response.status).toBe(403);
    expect(handleChatStream).not.toHaveBeenCalled();
  });

  it("drawer resolve creates a user-scoped thread when none exists", async () => {
    const createThread = jest.fn().mockResolvedValue(userThread);
    const listThreads = jest.fn().mockResolvedValue({ threads: [] });

    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
      },
    });
    mastra.getAgentById.mockReturnValue({
      getMemory: jest.fn().mockResolvedValue({
        getThreadById: jest.fn().mockResolvedValue(null),
        listThreads,
        createThread,
        updateThread: jest.fn(),
        recall: jest.fn().mockResolvedValue({ messages: [] }),
      }),
    });

    const response = await resolveThreadPOST(
      new Request("http://localhost/api/teller-agent/threads/resolve", {
        method: "POST",
        body: JSON.stringify({ entrypoint: "drawer" }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      thread: expect.objectContaining({ id: "thread-1" }),
      messages: [],
      created: true,
    });
    expect(createThread).toHaveBeenCalledWith(
      expect.objectContaining({
        resourceId: "teller-agent-chat:user_local_123",
      })
    );
    expect(createThread).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: expect.any(String) })
    );
  });

  it("drawer resolve returns recalled messages for an existing active thread", async () => {
    const recalledMessages = [
      {
        id: "message-1",
        threadId: "thread-1",
        resourceId: "teller-agent-chat:user_local_123",
        role: "assistant",
        content: JSON.stringify({
          parts: [{ type: "text", text: "Olá, Thomas." }],
        }),
        createdAt: new Date("2026-04-24T12:00:00.000Z"),
      },
    ];
    const uiMessages = [
      {
        id: "message-1",
        role: "assistant",
        parts: [{ type: "text", text: "Olá, Thomas." }],
      },
    ];
    const activeThread = {
      ...userThread,
      createdAt: new Date(),
      updatedAt: new Date(),
      metadata: {
        active: true,
        lastUserMessageAt: new Date().toISOString(),
      },
    };
    const listThreads = jest
      .fn()
      .mockResolvedValue({ threads: [activeThread] });
    const recall = jest.fn().mockResolvedValue({ messages: recalledMessages });

    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
      },
    });
    mastra.getAgentById.mockReturnValue({
      getMemory: jest.fn().mockResolvedValue({
        getThreadById: jest.fn().mockResolvedValue(activeThread),
        listThreads,
        createThread: jest.fn(),
        updateThread: jest.fn(),
        recall,
      }),
    });
    (toAISdkMessages as jest.Mock).mockReturnValueOnce(uiMessages);

    const response = await resolveThreadPOST(
      new Request("http://localhost/api/teller-agent/threads/resolve", {
        method: "POST",
        body: JSON.stringify({ entrypoint: "drawer" }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(recall).toHaveBeenCalledWith({
      threadId: "thread-1",
      resourceId: "teller-agent-chat:user_local_123",
    });
    expect(toAISdkMessages).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          id: "message-1",
          content: {
            parts: [{ type: "text", text: "Olá, Thomas." }],
          },
        }),
      ],
      {
        version: "v6",
      }
    );
    expect(payload).toEqual({
      thread: expect.objectContaining({ id: "thread-1" }),
      messages: uiMessages,
      created: false,
    });
  });

  it("rejects page entrypoint resolve requests", async () => {
    const createThread = jest.fn();

    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
      },
    });
    mastra.getAgentById.mockReturnValue({
      getMemory: jest.fn().mockResolvedValue({
        getThreadById: jest.fn().mockResolvedValue(null),
        listThreads: jest.fn().mockResolvedValue({ threads: [] }),
        createThread,
        updateThread: jest.fn(),
      }),
    });

    const response = await resolveThreadPOST(
      new Request("http://localhost/api/teller-agent/threads/resolve", {
        method: "POST",
        body: JSON.stringify({ entrypoint: "page" }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload).toEqual({
      success: false,
      error: "A origem da conversa da Teller não foi reconhecida.",
    });
    expect(createThread).not.toHaveBeenCalled();
  });

  it("thread list, create, and select endpoints enforce the user resource scope", async () => {
    const otherThread = {
      ...userThread,
      id: "other-thread",
      resourceId: "teller-agent-chat:other-user",
    };
    const listThreads = jest.fn().mockResolvedValue({ threads: [userThread] });
    const updateThread = jest.fn().mockResolvedValue(userThread);

    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
      },
    });
    mastra.getAgentById.mockReturnValue({
      getMemory: jest.fn().mockResolvedValue({
        getThreadById: jest
          .fn()
          .mockResolvedValueOnce(otherThread)
          .mockResolvedValueOnce(userThread),
        listThreads,
        createThread: jest.fn().mockResolvedValue(userThread),
        updateThread,
      }),
    });

    const listResponse = await threadsGET(
      new Request("http://localhost/api/teller-agent/threads")
    );
    const listPayload = await listResponse.json();

    expect(listPayload.threads).toEqual([
      expect.objectContaining({ id: "thread-1" }),
    ]);
    expect(listThreads).toHaveBeenCalledWith({
      filter: { resourceId: "teller-agent-chat:user_local_123" },
      perPage: false,
    });

    const createResponse = await threadsPOST(
      new Request("http://localhost/api/teller-agent/threads", {
        method: "POST",
      })
    );
    expect(createResponse.status).toBe(200);

    const foreignSelect = await selectThreadPOST(
      new Request(
        "http://localhost/api/teller-agent/threads/other-thread/select",
        { method: "POST" }
      ),
      { params: { threadId: "other-thread" } }
    );
    expect(foreignSelect.status).toBe(403);

    const selected = await selectThreadPOST(
      new Request("http://localhost/api/teller-agent/threads/thread-1/select", {
        method: "POST",
      }),
      { params: { threadId: "thread-1" } }
    );
    expect(selected.status).toBe(200);
    expect(updateThread).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "thread-1",
        metadata: expect.objectContaining({ active: true }),
      })
    );
  });
});
