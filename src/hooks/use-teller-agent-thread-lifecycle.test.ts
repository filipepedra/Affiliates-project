import type { UIMessage } from "ai";
import * as React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useChat } from "@ai-sdk/react";

jest.mock("@ai-sdk/react", () => ({
  useChat: jest.fn(),
}));

jest.mock("ai", () => ({
  DefaultChatTransport: jest.fn(),
}));

import {
  canApplyPersistedStreamMessages,
  useTellerAgentThreadLifecycle,
} from "./use-teller-agent-thread-lifecycle";

const mockUseChat = useChat as jest.MockedFunction<typeof useChat>;

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
};

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });

  return { promise, resolve, reject };
}

function textMessage({
  id,
  role,
  text,
}: {
  id?: string;
  role: "user" | "assistant";
  text: string;
}) {
  return {
    id: id ?? `${role}-${text}`,
    role,
    parts: [{ type: "text", text }],
  } as UIMessage;
}

function assistantWithParts(parts: unknown[]) {
  return {
    id: "assistant-with-parts",
    role: "assistant",
    parts,
  } as UIMessage;
}

function jsonResponse(
  payload: unknown,
  init?: { ok?: boolean; status?: number }
) {
  return {
    ok: init?.ok ?? true,
    status: init?.status ?? 200,
    json: jest.fn().mockResolvedValue(payload),
  } as unknown as Response;
}

describe("canApplyPersistedStreamMessages", () => {
  it("rejects persisted messages when the latest user text is empty", () => {
    expect(
      canApplyPersistedStreamMessages(
        [textMessage({ role: "user", text: "   " })],
        [
          textMessage({ role: "user", text: "   " }),
          textMessage({ role: "assistant", text: "Done" }),
        ]
      )
    ).toBe(false);
  });

  it("matches the latest user message by id before requiring assistant text", () => {
    expect(
      canApplyPersistedStreamMessages(
        [textMessage({ id: "user-1", role: "user", text: "Original" })],
        [
          textMessage({ id: "user-1", role: "user", text: "Persisted copy" }),
          textMessage({ role: "assistant", text: "Result ready" }),
        ]
      )
    ).toBe(true);
  });

  it("falls back to trimmed user text matching when there is no user id", () => {
    expect(
      canApplyPersistedStreamMessages(
        [textMessage({ id: "", role: "user", text: "  saldo  " })],
        [
          textMessage({ id: "persisted-user", role: "user", text: "saldo" }),
          textMessage({ role: "assistant", text: "R$ 100" }),
        ]
      )
    ).toBe(true);
  });

  it("rejects whitespace-only assistant text", () => {
    expect(
      canApplyPersistedStreamMessages(
        [textMessage({ id: "user-1", role: "user", text: "saldo" })],
        [
          textMessage({ id: "user-1", role: "user", text: "saldo" }),
          textMessage({ role: "assistant", text: "   " }),
        ]
      )
    ).toBe(false);
  });

  it("rejects active tool parts even when assistant text exists", () => {
    expect(
      canApplyPersistedStreamMessages(
        [textMessage({ id: "user-1", role: "user", text: "saldo" })],
        [
          textMessage({ id: "user-1", role: "user", text: "saldo" }),
          assistantWithParts([
            { type: "text", text: "Consultando" },
            { type: "tool-get_user_data", state: "input-streaming" },
          ]),
        ]
      )
    ).toBe(false);
  });

  it("accepts terminal tool parts with final assistant text", () => {
    expect(
      canApplyPersistedStreamMessages(
        [textMessage({ id: "user-1", role: "user", text: "saldo" })],
        [
          textMessage({ id: "user-1", role: "user", text: "saldo" }),
          assistantWithParts([
            { type: "text", text: "Seu saldo é R$ 100" },
            {
              type: "tool-get_user_data",
              state: "output-available",
              output: { rows: 1 },
            },
          ]),
        ]
      )
    ).toBe(true);
  });
});

describe("useTellerAgentThreadLifecycle", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseChat.mockImplementation(() => {
      const [messages, setMessages] = React.useState<UIMessage[]>([]);

      return {
        messages,
        setMessages,
        sendMessage: jest.fn(),
        status: "ready",
        stop: jest.fn(),
        error: undefined,
        clearError: jest.fn(),
      } as unknown as ReturnType<typeof useChat>;
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("resets active generation progress when switching threads", async () => {
    jest
      .spyOn(global, "fetch")
      .mockImplementation((input: RequestInfo | URL) => {
        const url = String(input);

        if (url === "/api/agent/threads/thread-a/select") {
          return Promise.resolve(jsonResponse({}));
        }

        if (url === "/api/agent/threads/thread-b/select") {
          return Promise.resolve(jsonResponse({}));
        }

        if (url === "/api/agent?threadId=thread-a") {
          return Promise.resolve(
            jsonResponse([textMessage({ role: "user", text: "Thread A" })])
          );
        }

        if (url === "/api/agent?threadId=thread-b") {
          return Promise.resolve(
            jsonResponse([textMessage({ role: "user", text: "Thread B" })])
          );
        }

        return Promise.reject(new Error(`Unexpected fetch: ${url}`));
      });

    const { result } = renderHook(() =>
      useTellerAgentThreadLifecycle({ api: "/api/agent", isOpen: false })
    );

    await act(async () => {
      await result.current.handleThreadSelect("thread-a");
    });

    expect(result.current.isReady).toBe(true);

    act(() => {
      result.current.handleSendMessage("Oi Teller");
    });

    expect(result.current.generationRunId).toBe(1);
    expect(result.current.progressMessageStartIndex).toBe(1);

    await act(async () => {
      await result.current.handleThreadSelect("thread-b");
    });

    expect(result.current.activeThreadId).toBe("thread-b");
    expect(result.current.generationRunId).toBe(0);
    expect(result.current.progressMessageStartIndex).toBe(0);
  });

  it("does not let a late hydrate response from a previous thread overwrite the selected thread", async () => {
    const threadAMessages = [
      textMessage({ id: "thread-a-user", role: "user", text: "Thread A" }),
    ];
    const threadBMessages = [
      textMessage({ id: "thread-b-user", role: "user", text: "Thread B" }),
    ];
    const hydrateThreadA = createDeferred<Response>();
    const hydrateThreadB = createDeferred<Response>();
    const fetchMock = jest
      .spyOn(global, "fetch")
      .mockImplementation((input: RequestInfo | URL) => {
        const url = String(input);

        if (url === "/api/agent/threads/thread-a/select") {
          return Promise.resolve(jsonResponse({}));
        }

        if (url === "/api/agent/threads/thread-b/select") {
          return Promise.resolve(jsonResponse({}));
        }

        if (url === "/api/agent?threadId=thread-a") {
          return hydrateThreadA.promise;
        }

        if (url === "/api/agent?threadId=thread-b") {
          return hydrateThreadB.promise;
        }

        return Promise.reject(new Error(`Unexpected fetch: ${url}`));
      });

    const { result } = renderHook(() =>
      useTellerAgentThreadLifecycle({ api: "/api/agent", isOpen: false })
    );

    let selectThreadAPromise: Promise<void>;
    await act(async () => {
      selectThreadAPromise = result.current.handleThreadSelect("thread-a");
      await Promise.resolve();
    });

    await waitFor(() => expect(result.current.activeThreadId).toBe("thread-a"));

    let selectThreadBPromise: Promise<void>;
    await act(async () => {
      selectThreadBPromise = result.current.handleThreadSelect("thread-b");
      await Promise.resolve();
    });

    await act(async () => {
      hydrateThreadB.resolve(jsonResponse(threadBMessages));
      await selectThreadBPromise;
    });

    expect(result.current.activeThreadId).toBe("thread-b");
    expect(result.current.messages).toEqual(threadBMessages);

    await act(async () => {
      hydrateThreadA.resolve(jsonResponse(threadAMessages));
      await selectThreadAPromise;
    });

    expect(result.current.activeThreadId).toBe("thread-b");
    expect(result.current.messages).toEqual(threadBMessages);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/agent?threadId=thread-a",
      expect.objectContaining({ cache: "no-store" })
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/agent?threadId=thread-b",
      expect.objectContaining({ cache: "no-store" })
    );
  });
});
