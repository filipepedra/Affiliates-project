/** @jest-environment node */

import { createUIMessageStreamResponse } from "ai";
import { NextResponse } from "next/server";
import { handleChatStream } from "@mastra/ai-sdk";
import { toAISdkMessages } from "@mastra/ai-sdk/ui";
import { GET, POST } from "./route";
import { POST as bootstrapPOST } from "./bootstrap/route";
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

describe("/api/teller-agent", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (createUIMessageStreamResponse as jest.Mock).mockReturnValue(
      new Response("stream")
    );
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
      },
    });
    (handleChatStream as jest.Mock).mockResolvedValue("mock-stream");

    const response = await POST(
      new Request("http://localhost/api/teller-agent", {
        method: "POST",
        body: JSON.stringify({ messages: [{ role: "user", parts: [] }] }),
      })
    );

    expect(response).toBeInstanceOf(Response);
    expect(handleChatStream).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: "teller-agent",
        params: expect.objectContaining({
          memory: expect.objectContaining({
            thread: "teller-agent:user_local_123",
            resource: "teller-agent-chat:user_local_123",
          }),
          requestContext: expect.objectContaining({
            get: expect.any(Function),
          }),
        }),
      })
    );

    const requestContext = (handleChatStream as jest.Mock).mock.calls[0][0]
      .params.requestContext;
    expect(requestContext.get("userId")).toBe("user_local_123");
    expect(requestContext.get("clerkUserId")).toBe("user_clerk_123");
    expect(requestContext.get("authChannel")).toBe("web_session");
  });

  it("allowlists only message params in POST chat streaming", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
      },
    });
    (handleChatStream as jest.Mock).mockResolvedValue("mock-stream");

    await POST(
      new Request("http://localhost/api/teller-agent", {
        method: "POST",
        body: JSON.stringify({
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
      thread: "teller-agent:user_local_123",
      resource: "teller-agent-chat:user_local_123",
    });
    expect(params.model).toBeUndefined();
    expect(params.systemPrompt).toBeUndefined();
  });

  it("recalls prior authenticated messages on GET with user-scoped memory ids", async () => {
    const recall = jest.fn().mockResolvedValue({
      messages: [{ id: "m1", role: "assistant" }],
    });
    const getMemory = jest.fn().mockResolvedValue({ recall });

    (requireUser as jest.Mock).mockResolvedValue({
      channel: "web_session",
      user: {
        id: "user_local_123",
        clerkId: "user_clerk_123",
      },
    });
    mastra.getAgentById.mockReturnValue({
      getMemory,
    });
    (toAISdkMessages as jest.Mock).mockReturnValue([
      { id: "ui-1", role: "assistant" },
    ]);

    const response = await GET(
      new Request("http://localhost/api/teller-agent", {
        method: "GET",
      })
    );
    const payload = await response.json();

    expect(recall).toHaveBeenCalledWith({
      threadId: "teller-agent:user_local_123",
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
      },
    });
    mastra.getAgentById.mockReturnValue({
      getMemory: jest.fn().mockResolvedValue({ recall }),
    });
    (toAISdkMessages as jest.Mock).mockReturnValue([
      { id: "ui-legacy", role: "user" },
    ]);

    const response = await GET(
      new Request("http://localhost/api/teller-agent", {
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
      new Request("http://localhost/api/teller-agent", {
        method: "GET",
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload).toEqual({
      success: false,
      error: "Nao consegui carregar o Teller Agent agora.",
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
      getMemory: jest.fn().mockResolvedValue({ recall }),
    });
    (toAISdkMessages as jest.Mock).mockReturnValue([]);

    const response = await GET(
      new Request("http://localhost/api/teller-agent", {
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
      getMemory: jest.fn().mockResolvedValue({ recall }),
    });
    (toAISdkMessages as jest.Mock).mockReturnValue([]);

    const response = await GET(
      new Request("http://localhost/api/teller-agent", {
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

    const response = await POST(
      new Request("http://localhost/api/teller-agent", {
        method: "POST",
        body: JSON.stringify({ messages: [{ role: "user", parts: [] }] }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload).toEqual({
      success: false,
      error: "Nao consegui processar a conversa do Teller Agent agora.",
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
    const createThread = jest.fn();
    const getThreadById = jest.fn();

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
        createThread,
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
      })
    );
    const payload = await response.json();

    expect(generate).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        toolChoice: "none",
        memory: {
          thread: "teller-agent:user_local_123",
          resource: "teller-agent-chat:user_local_123",
          options: {
            lastMessages: false,
            readOnly: true,
          },
        },
      })
    );
    expect(createThread).not.toHaveBeenCalled();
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
    const createThread = jest.fn();
    const getThreadById = jest.fn();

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
        createThread,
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
      })
    );
    const payload = await response.json();

    expect(generate).not.toHaveBeenCalled();
    expect(createThread).not.toHaveBeenCalled();
    expect(saveMessages).not.toHaveBeenCalled();
    expect(payload).toEqual([{ id: "ui-existing", role: "assistant" }]);
  });

  it("persists only one assistant greeting for an empty thread", async () => {
    const recall = jest
      .fn()
      .mockResolvedValueOnce({ messages: [] })
      .mockResolvedValueOnce({ messages: [] });
    const generate = jest.fn().mockResolvedValue({
      text: "Oi! Estou aqui para te ajudar.",
    });
    const saveMessages = jest.fn().mockResolvedValue({
      messages: [],
    });
    const createThread = jest.fn();
    const getThreadById = jest.fn().mockResolvedValue(null);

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
        createThread,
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
      })
    );
    const payload = await response.json();

    expect(getThreadById).toHaveBeenCalledWith({
      threadId: "teller-agent:user_local_123",
    });
    expect(generate).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        memory: {
          thread: "teller-agent:user_local_123",
          resource: "teller-agent-chat:user_local_123",
          options: {
            lastMessages: false,
            readOnly: true,
          },
        },
      })
    );
    expect(createThread).toHaveBeenCalledWith({
      threadId: "teller-agent:user_local_123",
      resourceId: "teller-agent-chat:user_local_123",
      title: "Teller Agent",
    });
    expect(saveMessages).toHaveBeenCalledWith({
      messages: [
        expect.objectContaining({
          id: expect.stringMatching(/^bootstrap:/),
          role: "assistant",
          threadId: "teller-agent:user_local_123",
          resourceId: "teller-agent-chat:user_local_123",
          content: expect.objectContaining({
            format: 2,
            content: "Oi! Estou aqui para te ajudar.",
          }),
        }),
      ],
    });
    expect(recall).toHaveBeenCalledTimes(2);
    expect(payload).toEqual([{ id: "ui-bootstrap", role: "assistant" }]);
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
        getThreadById: jest.fn(),
        createThread: jest.fn(),
        saveMessages: jest.fn(),
      }),
    });

    const response = await bootstrapPOST(
      new Request("http://localhost/api/teller-agent/bootstrap", {
        method: "POST",
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload).toEqual({
      success: false,
      error: "Nao consegui iniciar a conversa com a Teller agora.",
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

  it("returns 500 and reports telemetry when thread creation fails during bootstrap", async () => {
    const recall = jest
      .fn()
      .mockResolvedValueOnce({ messages: [] })
      .mockResolvedValueOnce({ messages: [] });
    const generate = jest.fn().mockResolvedValue({
      text: "Oi! Estou aqui para te ajudar.",
    });
    const createThread = jest
      .fn()
      .mockRejectedValue(new Error("create thread failed"));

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
        createThread,
        saveMessages: jest.fn(),
      }),
    });

    const response = await bootstrapPOST(
      new Request("http://localhost/api/teller-agent/bootstrap", {
        method: "POST",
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
        getThreadById: jest.fn().mockResolvedValue(null),
        createThread: jest.fn(),
        saveMessages,
      }),
    });

    const response = await bootstrapPOST(
      new Request("http://localhost/api/teller-agent/bootstrap", {
        method: "POST",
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
});
