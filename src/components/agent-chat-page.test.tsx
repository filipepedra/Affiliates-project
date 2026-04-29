import React, { type ReactNode } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

const mockSetMessages = jest.fn();
const mockSendMessage = jest.fn();
const mockStop = jest.fn();
const mockPosthogCapture = jest.fn();
const mockClearError = jest.fn();
const mockScrollToBottom = jest.fn(() => Promise.resolve(true));
type MockMessagePart = Record<string, unknown> & { type: string };
type MockChatMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  parts?: MockMessagePart[];
};
const mockUseChatOptions: Array<{
  transport?: {
    prepareSendMessagesRequest?: (args: { messages: unknown[] }) => unknown;
  };
  onError?: (error: Error) => void;
}> = [];
let mockSendMessageImpl: ((message: { text: string }) => unknown) | null = null;
let mockChatError: Error | undefined;
let mockChatStatus: "ready" | "submitted" | "streaming" | "error" = "ready";
let mockSetMessagesState:
  | React.Dispatch<React.SetStateAction<MockChatMessage[]>>
  | null = null;
let mockInitialMessages: MockChatMessage[] = [];
const mockThread = {
  id: "thread-1",
  title: "Nova conversa",
  createdAt: "2026-04-24T12:00:00.000Z",
  updatedAt: "2026-04-24T12:00:00.000Z",
  metadata: { active: true },
};
type PendingBootstrapResponse = {
  ok: boolean;
  json: () => Promise<
    Array<{
      id: string;
      role: "assistant";
      parts: Array<{ type: "text"; text: string }>;
    }>
  >;
};

jest.mock("@/app/globals.css", () => ({}));

jest.mock("@ai-sdk/react", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require("react") as typeof import("react");

  return {
    useChat: (options: {
      transport?: {
        prepareSendMessagesRequest?: (args: { messages: unknown[] }) => unknown;
      };
      onError?: (error: Error) => void;
    }) => {
      mockUseChatOptions.push(options);
      const [messages, setMessagesState] = React.useState(mockInitialMessages);
      mockSetMessagesState = setMessagesState;
      const setMessages = React.useCallback(
        (
          nextMessages:
            | typeof mockInitialMessages
            | ((
                messages: typeof mockInitialMessages
              ) => typeof mockInitialMessages)
        ) => {
          mockSetMessages(nextMessages);
          setMessagesState(currentMessages =>
            typeof nextMessages === "function"
              ? nextMessages(currentMessages)
              : nextMessages
          );
        },
        []
      );
      const sendMessage = React.useCallback(({ text }: { text: string }) => {
        mockSendMessage({ text });

        if (mockSendMessageImpl) {
          return mockSendMessageImpl({ text });
        }

        setMessagesState(currentMessages => [
          ...currentMessages,
          {
            id: `sent-${currentMessages.length + 1}`,
            role: "user",
            parts: [{ type: "text", text }],
          },
        ]);
        return Promise.resolve();
      }, []);

      return {
        messages,
        setMessages,
        sendMessage,
        status: mockChatStatus,
        stop: mockStop,
        error: mockChatError,
        clearError: mockClearError,
      };
    },
  };
});

jest.mock("ai", () => ({
  DefaultChatTransport: class DefaultChatTransport {
    api: string;
    prepareSendMessagesRequest?: unknown;

    constructor({
      api,
      prepareSendMessagesRequest,
    }: {
      api: string;
      prepareSendMessagesRequest?: unknown;
    }) {
      this.api = api;
      this.prepareSendMessagesRequest = prepareSendMessagesRequest;
    }
  },
}));

jest.mock("use-stick-to-bottom", () => ({
  useStickToBottom: () => ({
    contentRef: jest.fn(),
    scrollRef: jest.fn(),
    scrollToBottom: mockScrollToBottom,
    stopScroll: jest.fn(),
    isAtBottom: true,
    isNearBottom: true,
    escapedFromLock: false,
    state: {},
  }),
  useStickToBottomContext: () => ({
    contentRef: jest.fn(),
    scrollRef: jest.fn(),
    scrollToBottom: mockScrollToBottom,
    stopScroll: jest.fn(),
    isAtBottom: true,
    escapedFromLock: false,
    state: {},
  }),
}));

jest.mock("framer-motion", () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  motion: new Proxy(
    {},
    {
      get:
        (_target, key) =>
        ({
          children,
          ...props
        }: React.HTMLAttributes<HTMLElement> & {
          initial?: unknown;
          animate?: unknown;
          exit?: unknown;
          transition?: unknown;
          layout?: boolean;
        }) => {
          const cleanedProps = { ...props } as Record<string, unknown>;
          delete cleanedProps.initial;
          delete cleanedProps.animate;
          delete cleanedProps.exit;
          delete cleanedProps.transition;
          delete cleanedProps.layout;

          return React.createElement(
            typeof key === "string" ? key : "div",
            cleanedProps as React.HTMLAttributes<HTMLDivElement>,
            children
          );
        },
    }
  ),
}));

jest.mock("posthog-js/react", () => ({
  usePostHog: () => ({
    capture: mockPosthogCapture,
  }),
}));

jest.mock("@/components/ai-elements/conversation", () => ({
  Conversation: ({
    children,
    className,
    instance,
    ...props
  }: {
    children: ReactNode;
    className?: string;
    instance?: unknown;
  } & React.HTMLAttributes<HTMLDivElement>) => {
    void instance;

    return (
      <div data-testid="conversation" className={className} {...props}>
        {children}
      </div>
    );
  },
  ConversationContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  ConversationScrollButton: () => <div data-testid="conversation-scroll" />,
}));

jest.mock("@/components/ai-elements/message", () => ({
  Message: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  MessageContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  MessageResponse: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock("@/components/ai-elements/shimmer", () => ({
  Shimmer: ({ children }: { children: string }) => (
    <span data-testid="shimmer">{children}</span>
  ),
}));

jest.mock("@/components/ai-elements/reasoning", () => ({
  Reasoning: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ReasoningContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  ReasoningTrigger: ({
    getThinkingMessage,
  }: {
    getThinkingMessage?: () => ReactNode;
  }) => <button type="button">{getThinkingMessage?.() ?? "Raciocínio"}</button>,
}));

jest.mock("@/components/ai-elements/tool", () => ({
  Tool: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ToolContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ToolHeader: ({
    title,
    type,
    state,
  }: {
    title?: string;
    type: string;
    state: string;
  }) => <div>{title ?? `${type} ${state}`}</div>,
  ToolInput: ({ input }: { input: unknown }) => (
    <div>{JSON.stringify(input)}</div>
  ),
  ToolOutput: ({
    output,
    errorText,
  }: {
    output?: unknown;
    errorText?: string;
  }) => <div>{errorText ?? JSON.stringify(output)}</div>,
}));

jest.mock("@/components/ui/textarea", () => {
  const Textarea = React.forwardRef<
    HTMLTextAreaElement,
    React.ComponentProps<"textarea">
  >(({ children, ...props }, ref) => (
    <textarea ref={ref} {...props}>
      {children}
    </textarea>
  ));
  Textarea.displayName = "TextareaMock";

  return { Textarea };
});

jest.mock("@/components/ui/popover", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require("react") as typeof import("react");

  const PopoverContext = React.createContext<{
    open: boolean;
    onOpenChange?: (open: boolean) => void;
  } | null>(null);

  return {
    Popover: ({
      children,
      open = false,
      onOpenChange,
    }: {
      children: ReactNode;
      open?: boolean;
      onOpenChange?: (open: boolean) => void;
    }) => (
      <PopoverContext.Provider value={{ open, onOpenChange }}>
        <div>{children}</div>
      </PopoverContext.Provider>
    ),
    PopoverTrigger: ({ children }: { children: React.ReactElement }) => {
      const context = React.useContext(PopoverContext);

      return React.cloneElement(children, {
        onClick: (event: React.MouseEvent<HTMLElement>) => {
          children.props.onClick?.(event);
          context?.onOpenChange?.(!context.open);
        },
      });
    },
    PopoverContent: ({
      children,
      portalled = true,
    }: {
      children: ReactNode;
      portalled?: boolean;
    }) => {
      const context = React.useContext(PopoverContext);

      if (!context?.open) {
        return null;
      }

      return (
        <div
          data-testid="quick-actions-popover"
          data-portalled={String(portalled)}
        >
          {children}
        </div>
      );
    },
  };
});

jest.mock("@/components/ui/scroll-area", () => {
  const ScrollArea = React.forwardRef<
    HTMLDivElement,
    { children: ReactNode; className?: string }
  >(({ children, className }, ref) => (
    <div ref={ref} className={className}>
      <div data-radix-scroll-area-viewport="">{children}</div>
    </div>
  ));
  ScrollArea.displayName = "ScrollAreaMock";

  return { ScrollArea };
});

import { TELLER_AGENT_ANALYTICS } from "@/lib/analytics/teller-agent-events";
import { AgentChatPage } from "./agent-chat-page";

function mockResolvedThreadFetch(messages: unknown[] = []) {
  global.fetch = jest
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ thread: mockThread, created: false }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => messages,
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => [],
    }) as jest.Mock;
}

describe("AgentChatPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseChatOptions.length = 0;
    mockSendMessageImpl = null;
    mockChatError = undefined;
    mockChatStatus = "ready";
    mockSetMessagesState = null;
    mockInitialMessages = [];
    mockResolvedThreadFetch();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("shows the neutral composer controls by default", async () => {
    const { container } = render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    const layout = container.firstChild as HTMLElement;
    expect(layout).toHaveAttribute("data-layout", "drawer");
    expect(layout.className).toContain("min-h-0");
    expect(layout.className).not.toContain("h-screen");
    expect(
      screen.getByRole("button", { name: "Abrir ações rápidas" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Microfone" })
    ).not.toBeInTheDocument();
    expect(
      screen.getByPlaceholderText("Fale com a Teller")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Abrir ações rápidas" }).className
    ).toContain("bg-secondary");
    expect(container.innerHTML).toContain("rounded-[2rem] bg-secondary px-4");
  });

  it("triggers bootstrap only after empty hydration", async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ thread: mockThread, created: true }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [],
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            id: "boot-1",
            role: "assistant",
            parts: [{ type: "text", text: "Oi, sou a Teller." }],
          },
        ],
      }) as jest.Mock;

    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(3);
    });

    expect((global.fetch as jest.Mock).mock.calls[0]?.[0]).toBe(
      "/api/teller-agent/threads/resolve"
    );
    expect((global.fetch as jest.Mock).mock.calls[1]?.[0]).toBe(
      "/api/teller-agent?threadId=thread-1"
    );
    expect((global.fetch as jest.Mock).mock.calls[2]?.[0]).toBe(
      "/api/teller-agent/bootstrap"
    );

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
      expect(mockSetMessages).toHaveBeenCalledWith([
        {
          id: "boot-1",
          role: "assistant",
          parts: [{ type: "text", text: "Oi, sou a Teller." }],
        },
      ]);
    });
  });

  it("renders hydrated persisted history from the API", async () => {
    mockResolvedThreadFetch([
      {
        id: "persisted-user",
        role: "user",
        parts: [{ type: "text", text: "Quanto é 5 + 6?" }],
      },
      {
        id: "persisted-assistant",
        role: "assistant",
        parts: [{ type: "text", text: "5 + 6 é igual a 11." }],
      },
    ]);

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(await screen.findByText("Quanto é 5 + 6?")).toBeInTheDocument();
    expect(await screen.findByText("5 + 6 é igual a 11.")).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(global.fetch).not.toHaveBeenCalledWith(
      "/api/teller-agent/bootstrap",
      expect.anything()
    );
  });

  it("renders all Firecrawl tool parts as web_search", async () => {
    const firecrawlToolTypes = [
      "tool-firecrawl_search",
      "tool-firecrawl_scrape",
      "tool-firecrawl_extract",
    ];

    mockResolvedThreadFetch([
      {
        id: "persisted-assistant",
        role: "assistant",
        parts: firecrawlToolTypes.map(type => ({
          type,
          state: "output-available",
          input: {},
          output: { ok: true },
        })),
      },
    ]);

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(await screen.findAllByText("web_search")).toHaveLength(
      firecrawlToolTypes.length
    );
    for (const type of firecrawlToolTypes) {
      expect(screen.queryByText(type)).not.toBeInTheDocument();
    }
  });

  it("polls persisted thread history while a long stream remains active", async () => {
    jest.useFakeTimers();
    mockChatStatus = "streaming";
    mockInitialMessages = [
      {
        id: "local-user",
        role: "user",
        parts: [{ type: "text", text: "Faça uma busca profunda" }],
      },
      {
        id: "local-assistant",
        role: "assistant",
        parts: [
          {
            type: "tool-firecrawl_extract",
            state: "input-available",
            input: {},
          },
        ],
      },
    ];

    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ thread: mockThread, created: false }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => mockInitialMessages,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            id: "local-user",
            role: "user",
            parts: [{ type: "text", text: "Faça uma busca profunda" }],
          },
          {
            id: "persisted-assistant",
            role: "assistant",
            parts: [
              {
                type: "tool-firecrawl_extract",
                state: "output-available",
                input: {},
                output: { ok: true },
              },
              {
                type: "text",
                text: "Resultado recuperado sem refresh manual",
              },
            ],
          },
        ],
      }) as jest.Mock;

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(
      await screen.findByText("Faça uma busca profunda")
    ).toBeInTheDocument();

    await act(async () => {
      jest.advanceTimersByTime(5_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(
      await screen.findByText("Resultado recuperado sem refresh manual")
    ).toBeInTheDocument();
    expect(global.fetch).toHaveBeenLastCalledWith(
      "/api/teller-agent?threadId=thread-1",
      expect.objectContaining({ cache: "no-store" })
    );
    expect(mockStop).toHaveBeenCalledTimes(1);
  });

  it("does not recover a live stream from an older repeated prompt with a different message id", async () => {
    jest.useFakeTimers();
    mockChatStatus = "streaming";
    mockInitialMessages = [
      {
        id: "local-user-2",
        role: "user",
        parts: [{ type: "text", text: "Qual a Selic hoje?" }],
      },
      {
        id: "local-assistant-2",
        role: "assistant",
        parts: [
          {
            type: "tool-firecrawl_search",
            state: "input-available",
            input: {},
          },
        ],
      },
    ];

    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ thread: mockThread, created: false }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => mockInitialMessages,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            id: "local-user-1",
            role: "user",
            parts: [{ type: "text", text: "Qual a Selic hoje?" }],
          },
          {
            id: "persisted-assistant-1",
            role: "assistant",
            parts: [{ type: "text", text: "Resposta antiga da Selic" }],
          },
        ],
      }) as jest.Mock;

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(await screen.findByText("Qual a Selic hoje?")).toBeInTheDocument();

    await act(async () => {
      jest.advanceTimersByTime(5_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockStop).not.toHaveBeenCalled();
    expect(
      screen.queryByText("Resposta antiga da Selic")
    ).not.toBeInTheDocument();
  });

  it("keeps a deep Firecrawl stream alive while web_search is still running", async () => {
    jest.useFakeTimers();
    mockChatStatus = "streaming";
    mockInitialMessages = [
      {
        id: "local-user",
        role: "user",
        parts: [{ type: "text", text: "Faça uma busca profunda" }],
      },
      {
        id: "local-assistant",
        role: "assistant",
        parts: [
          {
            type: "tool-get_user_data",
            state: "output-available",
            input: {},
            output: { ok: true },
          },
          {
            type: "tool-firecrawl_extract",
            state: "input-available",
            input: {},
          },
        ],
      },
    ];

    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ thread: mockThread, created: false }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => mockInitialMessages,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            id: "local-user",
            role: "user",
            parts: [{ type: "text", text: "Faça uma busca profunda" }],
          },
          {
            id: "persisted-assistant",
            role: "assistant",
            parts: [
              {
                type: "tool-get_user_data",
                state: "output-available",
                input: {},
                output: { ok: true },
              },
              {
                type: "tool-firecrawl_extract",
                state: "input-available",
                input: {},
              },
            ],
          },
        ],
      }) as jest.Mock;

    render(<AgentChatPage api="/api/teller-agent" />);

    const textarea = screen.getByPlaceholderText(
      "Fale com a Teller"
    ) as HTMLTextAreaElement;

    expect(textarea).toBeDisabled();

    await act(async () => {
      jest.advanceTimersByTime(5_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockStop).not.toHaveBeenCalled();
    expect(
      screen.queryByText("Não consegui enviar sua mensagem. Tente novamente.")
    ).not.toBeInTheDocument();
    expect(textarea).toBeDisabled();
  });

  it("unlocks the composer after persisted history recovers a stuck stream", async () => {
    jest.useFakeTimers();
    mockChatStatus = "streaming";
    mockInitialMessages = [
      {
        id: "local-user",
        role: "user",
        parts: [{ type: "text", text: "Faça uma busca profunda" }],
      },
    ];

    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ thread: mockThread, created: false }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => mockInitialMessages,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            id: "local-user",
            role: "user",
            parts: [{ type: "text", text: "Faça uma busca profunda" }],
          },
          {
            id: "persisted-assistant",
            role: "assistant",
            parts: [{ type: "text", text: "Resposta final persistida" }],
          },
        ],
      }) as jest.Mock;

    render(<AgentChatPage api="/api/teller-agent" />);

    const textarea = screen.getByPlaceholderText(
      "Fale com a Teller"
    ) as HTMLTextAreaElement;

    expect(textarea).toBeDisabled();

    await act(async () => {
      jest.advanceTimersByTime(5_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(
      await screen.findByText("Resposta final persistida")
    ).toBeInTheDocument();

    const recoveredTextarea = screen.getByPlaceholderText(
      "Fale com a Teller"
    ) as HTMLTextAreaElement;

    expect(recoveredTextarea).not.toBeDisabled();

    fireEvent.change(recoveredTextarea, {
      target: { value: "Agora compare com CDB" },
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: "Enviar mensagem",
      })
    );

    expect(mockSendMessage).toHaveBeenCalledWith({
      text: "Agora compare com CDB",
    });
  });

  it("retries hydration after an aborted first mount", async () => {
    const firstFetch = new Promise<Response>((_resolve, reject) => {
      const abortError = new DOMException("Aborted", "AbortError");

      setTimeout(() => reject(abortError), 0);
    });

    global.fetch = jest
      .fn()
      .mockReturnValueOnce(firstFetch)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ thread: mockThread, created: false }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            id: "persisted-after-abort",
            role: "assistant",
            parts: [{ type: "text", text: "Histórico recuperado" }],
          },
        ],
      }) as jest.Mock;

    const firstRender = render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    firstRender.unmount();

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(await screen.findByText("Histórico recuperado")).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledTimes(3);
  });

  it("does not duplicate bootstrap on remount or reopen", async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ thread: mockThread, created: true }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [],
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [{ id: "boot-1", role: "assistant" }],
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ thread: mockThread, created: false }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [{ id: "boot-1", role: "assistant" }],
      }) as jest.Mock;

    const firstRender = render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(3);
    });

    firstRender.unmount();

    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(5);
    });

    expect(
      (global.fetch as jest.Mock).mock.calls.filter(
        ([url]) => url === "/api/teller-agent/bootstrap"
      )
    ).toHaveLength(1);
  });

  it("keeps manual send available when bootstrap fails", async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ thread: mockThread, created: true }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [],
      })
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ success: false }),
      }) as jest.Mock;

    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(3);
    });

    const textarea = screen.getByPlaceholderText(
      "Fale com a Teller"
    ) as HTMLTextAreaElement;

    fireEvent.change(textarea, { target: { value: "Me ajuda com meu saldo" } });
    fireEvent.click(
      screen.getByRole("button", {
        name: "Enviar mensagem",
      })
    );

    expect(mockSendMessage).toHaveBeenCalledWith({
      text: "Me ajuda com meu saldo",
    });
  });

  it("keeps the conversation pinned to the bottom after sending a message", async () => {
    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    const textarea = screen.getByPlaceholderText(
      "Fale com a Teller"
    ) as HTMLTextAreaElement;

    fireEvent.change(textarea, { target: { value: "Ver minhas transações" } });
    fireEvent.click(
      screen.getByRole("button", {
        name: "Enviar mensagem",
      })
    );

    await waitFor(() => {
      expect(mockScrollToBottom).toHaveBeenCalledWith(
        expect.objectContaining({
          ignoreEscapes: true,
        })
      );
    });
  });

  it("prepares chat requests only after the active thread is hydrated", async () => {
    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(3);
    });

    const prepareSendMessagesRequest =
      mockUseChatOptions[0]?.transport?.prepareSendMessagesRequest;

    expect(prepareSendMessagesRequest?.({ messages: [] })).toEqual({
      body: {
        messages: [],
        threadId: "thread-1",
      },
    });

    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          thread: { ...mockThread, id: "thread-new" },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [],
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [],
      });

    fireEvent.click(
      screen.getByRole("button", { name: "Abrir ações rápidas" })
    );
    fireEvent.click(screen.getByRole("button", { name: /Nova conversa/i }));

    await waitFor(() => {
      expect((global.fetch as jest.Mock).mock.calls[4]?.[0]).toBe(
        "/api/teller-agent?threadId=thread-new"
      );
    });

    expect(prepareSendMessagesRequest?.({ messages: [] })).toEqual({
      body: {
        messages: [],
        threadId: "thread-new",
      },
    });
  });

  it("does not pair stale messages with a new thread while hydration is pending", async () => {
    let resolveHydration: (value: Response) => void = () => {
      throw new Error("Expected pending hydration request");
    };

    mockResolvedThreadFetch([
      {
        id: "current-message",
        role: "assistant",
        parts: [{ type: "text", text: "Conversa atual" }],
      },
    ]);

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(await screen.findByText("Conversa atual")).toBeInTheDocument();

    const prepareSendMessagesRequest =
      mockUseChatOptions[0]?.transport?.prepareSendMessagesRequest;

    (global.fetch as jest.Mock).mockReset();
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          thread: { ...mockThread, id: "thread-new" },
        }),
      })
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveHydration = resolve;
          })
      )
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [],
      });

    fireEvent.click(
      screen.getByRole("button", { name: "Abrir ações rápidas" })
    );
    fireEvent.click(screen.getByRole("button", { name: /Nova conversa/i }));

    await waitFor(() => {
      expect((global.fetch as jest.Mock).mock.calls[0]?.[0]).toBe(
        "/api/teller-agent/threads"
      );
    });

    expect(
      prepareSendMessagesRequest?.({
        messages: [
          {
            id: "current-message",
            role: "assistant",
            parts: [{ type: "text", text: "Conversa atual" }],
          },
        ],
      })
    ).toEqual({
      body: {
        messages: [
          {
            id: "current-message",
            role: "assistant",
            parts: [{ type: "text", text: "Conversa atual" }],
          },
        ],
        threadId: null,
      },
    });

    resolveHydration({
      ok: true,
      json: async () => [],
    } as Response);

    await waitFor(() => {
      expect(prepareSendMessagesRequest?.({ messages: [] })).toEqual({
        body: {
          messages: [],
          threadId: "thread-new",
        },
      });
    });
  });

  it("shows a Portuguese error when sending a chat message fails", async () => {
    mockSendMessageImpl = () => Promise.reject(new Error("Request failed"));

    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    const textarea = screen.getByPlaceholderText(
      "Fale com a Teller"
    ) as HTMLTextAreaElement;

    fireEvent.change(textarea, { target: { value: "Oi" } });
    fireEvent.click(
      screen.getByRole("button", {
        name: "Enviar mensagem",
      })
    );

    expect(
      await screen.findByText(
        "Não consegui enviar sua mensagem. Tente novamente."
      )
    ).toBeInTheDocument();
  });

  it("does not let late bootstrap hydration overwrite an active conversation", async () => {
    let resolveBootstrap: ((value: PendingBootstrapResponse) => void) | null =
      null;

    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ thread: mockThread, created: true }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [],
      })
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveBootstrap = resolve;
          })
      ) as jest.Mock;

    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(3);
    });

    const textarea = screen.getByPlaceholderText(
      "Fale com a Teller"
    ) as HTMLTextAreaElement;

    fireEvent.change(textarea, {
      target: { value: "Mensagem enviada antes do bootstrap" },
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: "Enviar mensagem",
      })
    );

    expect(resolveBootstrap).not.toBeNull();
    if (!resolveBootstrap) {
      throw new Error("Expected bootstrap request to still be pending");
    }

    const bootstrapResolver: (value: PendingBootstrapResponse) => void =
      resolveBootstrap;

    bootstrapResolver({
      ok: true,
      json: async () => [
        {
          id: "boot-1",
          role: "assistant",
          parts: [{ type: "text", text: "Oi, sou a Teller." }],
        },
      ],
    });

    await waitFor(() => {
      expect(mockSendMessage).toHaveBeenCalledWith({
        text: "Mensagem enviada antes do bootstrap",
      });
    });

    expect(
      screen.getByText("Mensagem enviada antes do bootstrap")
    ).toBeInTheDocument();
    expect(screen.queryByText("Oi, sou a Teller.")).not.toBeInTheDocument();
  });

  it("swaps to the typing state and sends the message before resetting", async () => {
    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    const textarea = screen.getByPlaceholderText(
      "Fale com a Teller"
    ) as HTMLTextAreaElement;

    fireEvent.change(textarea, { target: { value: "Quero ajuda com PIX" } });

    expect(
      screen.queryByRole("button", { name: "Abrir ações rápidas" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Microfone" })
    ).not.toBeInTheDocument();

    const submitButton = screen.getByRole("button", {
      name: "Enviar mensagem",
    });
    expect(submitButton).toBeInTheDocument();

    fireEvent.click(submitButton);

    expect(mockSendMessage).toHaveBeenCalledWith({
      text: "Quero ajuda com PIX",
    });
    await waitFor(() => {
      expect(screen.getByPlaceholderText("Fale com a Teller")).toHaveValue("");
      expect(
        screen.getByRole("button", { name: "Abrir ações rápidas" })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Microfone" })
      ).not.toBeInTheDocument();
    });
  });

  it("shows one shimmered Pensando while waiting before first text", async () => {
    jest.useFakeTimers();
    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    fireEvent.change(screen.getByPlaceholderText("Fale com a Teller"), {
      target: { value: "Quanto é 13 + 17?" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    expect(
      screen.queryByTestId("teller-agent-progress")
    ).not.toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(700);
    });

    expect(screen.getByTestId("teller-agent-progress")).toBeInTheDocument();
    expect(screen.getByTestId("shimmer")).toHaveTextContent("Pensando");
    expect(screen.getAllByTestId("teller-agent-progress")).toHaveLength(1);
  });

  it("hides progress while assistant text is actively streaming", async () => {
    jest.useFakeTimers();
    const { rerender } = render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    fireEvent.change(screen.getByPlaceholderText("Fale com a Teller"), {
      target: { value: "Quanto é 13 + 17?" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    act(() => {
      jest.advanceTimersByTime(700);
    });
    expect(screen.getByText("Pensando")).toBeInTheDocument();

    mockChatStatus = "streaming";
    act(() => {
      mockSetMessagesState?.([
        {
          id: "u1",
          role: "user",
          parts: [{ type: "text", text: "Quanto é 13 + 17?" }],
        },
        {
          id: "a1",
          role: "assistant",
          parts: [{ type: "text", text: "Calculando...", state: "streaming" }],
        },
      ]);
    });
    rerender(<AgentChatPage api="/api/teller-agent" />);

    expect(
      screen.queryByTestId("teller-agent-progress")
    ).not.toBeInTheDocument();
  });

  it("shows Pensando after a 700ms pause in text streaming", async () => {
    jest.useFakeTimers();
    const { rerender } = render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    fireEvent.change(screen.getByPlaceholderText("Fale com a Teller"), {
      target: { value: "Quanto é 13 + 17?" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    mockChatStatus = "streaming";
    act(() => {
      mockSetMessagesState?.([
        {
          id: "u1",
          role: "user",
          parts: [{ type: "text", text: "Quanto é 13 + 17?" }],
        },
        {
          id: "a1",
          role: "assistant",
          parts: [{ type: "text", text: "Calculando...", state: "streaming" }],
        },
      ]);
    });
    rerender(<AgentChatPage api="/api/teller-agent" />);

    act(() => {
      jest.advanceTimersByTime(699);
    });

    expect(
      screen.queryByTestId("teller-agent-progress")
    ).not.toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(1);
    });

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Pensando"
    );
  });

  it("shows get_user_data start, success, and error labels one at a time", async () => {
    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    fireEvent.change(screen.getByPlaceholderText("Fale com a Teller"), {
      target: { value: "Quanto gastei este mês?" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    mockChatStatus = "streaming";
    act(() => {
      mockSetMessagesState?.([
        {
          id: "u1",
          role: "user",
          parts: [{ type: "text", text: "Quanto gastei este mês?" }],
        },
        {
          id: "a1",
          role: "assistant",
          parts: [
            {
              type: "tool-get_user_data",
              state: "input-available",
              toolCallId: "tool-1",
              input: { query: "SELECT 1" },
            },
          ],
        },
      ]);
    });

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Consultando seus dados financeiros"
    );
    expect(
      screen.queryByText("Dados financeiros carregados")
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Não consegui consultar seus dados financeiros")
    ).not.toBeInTheDocument();

    act(() => {
      mockSetMessagesState?.([
        {
          id: "u1",
          role: "user",
          parts: [{ type: "text", text: "Quanto gastei este mês?" }],
        },
        {
          id: "a1",
          role: "assistant",
          parts: [
            {
              type: "tool-get_user_data",
              state: "output-available",
              toolCallId: "tool-1",
              input: { query: "SELECT 1" },
              output: { rows: 1 },
            },
          ],
        },
      ]);
    });

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Dados financeiros carregados"
    );
    expect(
      screen.queryByText("Consultando seus dados financeiros")
    ).not.toBeInTheDocument();

    act(() => {
      mockSetMessagesState?.([
        {
          id: "u1",
          role: "user",
          parts: [{ type: "text", text: "Quanto gastei este mês?" }],
        },
        {
          id: "a1",
          role: "assistant",
          parts: [
            {
              type: "tool-get_user_data",
              state: "output-error",
              toolCallId: "tool-1",
              input: { query: "SELECT 1" },
              errorText: "Tool failed",
            },
          ],
        },
      ]);
    });

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Não consegui consultar seus dados financeiros"
    );
  });

  it("keeps terminal labels briefly before hiding them", async () => {
    jest.useFakeTimers();
    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    fireEvent.change(screen.getByPlaceholderText("Fale com a Teller"), {
      target: { value: "Quanto gastei este mês?" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    mockChatStatus = "streaming";
    act(() => {
      mockSetMessagesState?.([
        {
          id: "u1",
          role: "user",
          parts: [{ type: "text", text: "Quanto gastei este mês?" }],
        },
        {
          id: "a1",
          role: "assistant",
          parts: [
            {
              type: "tool-get_user_data",
              state: "output-denied",
              toolCallId: "tool-1",
              input: { query: "SELECT 1" },
            },
          ],
        },
      ]);
    });

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Não consegui consultar seus dados financeiros"
    );

    act(() => {
      jest.advanceTimersByTime(999);
    });

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Não consegui consultar seus dados financeiros"
    );

    act(() => {
      jest.advanceTimersByTime(1);
    });

    expect(
      screen.queryByTestId("teller-agent-progress")
    ).not.toBeInTheDocument();
  });

  it("uses generic labels for non-financial tools", async () => {
    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    fireEvent.change(screen.getByPlaceholderText("Fale com a Teller"), {
      target: { value: "Busque informações externas" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    mockChatStatus = "streaming";
    act(() => {
      mockSetMessagesState?.([
        {
          id: "u1",
          role: "user",
          parts: [{ type: "text", text: "Busque informações externas" }],
        },
        {
          id: "a1",
          role: "assistant",
          parts: [
            {
              type: "tool-web_search",
              state: "input-available",
              toolCallId: "tool-1",
              input: { query: "taxa selic" },
            },
          ],
        },
      ]);
    });

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Executando ferramenta"
    );

    act(() => {
      mockSetMessagesState?.([
        {
          id: "u1",
          role: "user",
          parts: [{ type: "text", text: "Busque informações externas" }],
        },
        {
          id: "a1",
          role: "assistant",
          parts: [
            {
              type: "tool-web_search",
              state: "output-available",
              toolCallId: "tool-1",
              input: { query: "taxa selic" },
              output: { results: 1 },
            },
          ],
        },
      ]);
    });

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Ferramenta concluída"
    );
  });

  it("keeps rendering real Tool parts with their actual status", async () => {
    mockInitialMessages = [
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-get_user_data",
            state: "output-available",
            toolCallId: "tool-1",
            input: { query: "SELECT 1" },
            output: { rows: 1 },
          },
        ],
      },
    ];

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(
      screen.getByText("tool-get_user_data output-available")
    ).toBeInTheDocument();
    expect(screen.getByText(JSON.stringify({ rows: 1 }))).toBeInTheDocument();
  });

  it("renders non-empty reasoning parts separately from progress", async () => {
    mockInitialMessages = [
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "reasoning",
            text: "Vou calcular a soma antes de responder.",
            state: "done",
          },
          { type: "text", text: "13 + 17 = 30." },
        ],
      },
    ];

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(screen.getByText("Raciocínio")).toBeInTheDocument();
    expect(
      screen.getByText("Vou calcular a soma antes de responder.")
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("teller-agent-progress")
    ).not.toBeInTheDocument();
  });

  it("ignores empty reasoning parts", async () => {
    mockInitialMessages = [
      {
        id: "a1",
        role: "assistant",
        parts: [
          { type: "reasoning", text: "   ", state: "done" },
          { type: "text", text: "Resposta pronta." },
        ],
      },
    ];

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(screen.queryByText("Raciocínio")).not.toBeInTheDocument();
    expect(screen.getByText("Resposta pronta.")).toBeInTheDocument();
  });

  it("grows the composer until 9 lines and then enables textarea scroll", async () => {
    jest.spyOn(window, "getComputedStyle").mockReturnValue({
      lineHeight: "24px",
      paddingTop: "12px",
      paddingBottom: "12px",
      borderTopWidth: "0px",
      borderBottomWidth: "0px",
    } as CSSStyleDeclaration);

    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    const textarea = screen.getByPlaceholderText(
      "Fale com a Teller"
    ) as HTMLTextAreaElement;

    let scrollHeightValue = 120;
    const originalScrollHeight = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "scrollHeight"
    );

    Object.defineProperty(HTMLTextAreaElement.prototype, "scrollHeight", {
      configurable: true,
      get: () => scrollHeightValue,
    });

    fireEvent.change(textarea, { target: { value: "Mensagem curta" } });

    await waitFor(() => {
      const resizedTextarea = screen.getByPlaceholderText(
        "Fale com a Teller"
      ) as HTMLTextAreaElement;

      expect(resizedTextarea.style.height).toBe("120px");
      expect(resizedTextarea.style.overflowY).toBe("hidden");
    });

    scrollHeightValue = 320;

    const expandedTextarea = screen.getByPlaceholderText(
      "Fale com a Teller"
    ) as HTMLTextAreaElement;

    fireEvent.change(expandedTextarea, {
      target: {
        value: "Mensagem longa o suficiente para passar de nove linhas",
      },
    });

    await waitFor(() => {
      const resizedTextarea = screen.getByPlaceholderText(
        "Fale com a Teller"
      ) as HTMLTextAreaElement;

      expect(resizedTextarea.style.height).toBe("240px");
      expect(resizedTextarea.style.overflowY).toBe("auto");
      expect(screen.getByTestId("submit-button").className).toContain("mb-1.5");
    });

    if (originalScrollHeight) {
      Object.defineProperty(
        HTMLTextAreaElement.prototype,
        "scrollHeight",
        originalScrollHeight
      );
    }
  });

  it("fills available quick actions while keeping PIX blocked", async () => {
    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Abrir ações rápidas" })
    );

    expect(screen.getByTestId("quick-actions-popover")).toBeInTheDocument();
    expect(screen.getByTestId("quick-actions-popover")).toHaveAttribute(
      "data-portalled",
      "false"
    );
    expect(mockPosthogCapture).toHaveBeenCalledWith(
      TELLER_AGENT_ANALYTICS.composerMenuOpened,
      { surface: "drawer" }
    );
    expect(screen.getByTestId("quick-actions-trigger")).toHaveAttribute(
      "data-state",
      "open"
    );
    expect(screen.getByTestId("quick-actions-trigger-icon")).toHaveAttribute(
      "data-state",
      "open"
    );

    const billingAction = screen.getByRole("button", {
      name: /Cobrança/i,
    });
    const splitExpensesAction = screen.getByRole("button", {
      name: /Dividir gastos/i,
    });
    const travelPlanningAction = screen.getByRole("button", {
      name: /Planejar viagem/i,
    });
    const purchaseAnalysisAction = screen.getByRole("button", {
      name: /Analisar compra/i,
    });

    expect(billingAction.compareDocumentPosition(splitExpensesAction)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(
      splitExpensesAction.compareDocumentPosition(travelPlanningAction)
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(
      travelPlanningAction.compareDocumentPosition(purchaseAnalysisAction)
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    fireEvent.click(purchaseAnalysisAction);

    expect(screen.getByDisplayValue("Analisar compra")).toBeInTheDocument();
    expect(mockSendMessage).not.toHaveBeenCalled();
    expect(mockPosthogCapture).toHaveBeenCalledWith(
      TELLER_AGENT_ANALYTICS.composerOptionSelected,
      expect.objectContaining({
        optionId: "purchase-analysis",
        surface: "drawer",
      })
    );

    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Abrir ações rápidas/i })
    );
    fireEvent.click(screen.getByRole("button", { name: /Fazer PIX/i }));

    expect(screen.queryByDisplayValue("Fazer PIX")).not.toBeInTheDocument();
    expect(screen.getAllByText("Em breve")).toHaveLength(1);
    expect(mockPosthogCapture).not.toHaveBeenCalledWith(
      TELLER_AGENT_ANALYTICS.composerOptionSelected,
      expect.objectContaining({ optionId: "pix" })
    );
  });

  it("hydrates history defensively when the API returns a non-array payload", async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ thread: mockThread, created: false }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ messages: [] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [],
      }) as jest.Mock;

    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });
  });

  it("aborts the history request on unmount", async () => {
    const abortSignals: AbortSignal[] = [];

    global.fetch = jest
      .fn()
      .mockImplementation(async (_input: string, init?: RequestInit) => {
        abortSignals.push(init?.signal as AbortSignal);
        return {
          ok: true,
          json: async () => [],
        };
      }) as jest.Mock;

    const { unmount } = render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalled();
    });

    unmount();

    expect(abortSignals).toHaveLength(1);
    expect(abortSignals.every(signal => signal?.aborted)).toBe(true);
  });

  it("returns the quick-actions trigger to the plus state when the menu closes", async () => {
    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    const getTrigger = () => screen.getByTestId("quick-actions-trigger");
    const getIcon = () => screen.getByTestId("quick-actions-trigger-icon");

    expect(getTrigger()).toHaveAttribute("data-state", "closed");
    expect(getIcon()).toHaveAttribute("data-state", "closed");

    fireEvent.click(getTrigger());

    expect(getTrigger()).toHaveAttribute("data-state", "open");
    expect(getIcon()).toHaveAttribute("data-state", "open");

    fireEvent.click(getTrigger());

    expect(getTrigger()).toHaveAttribute("data-state", "closed");
    expect(getIcon()).toHaveAttribute("data-state", "closed");
  });

  it("keeps drawer layout and placeholder stable", async () => {
    const { container } = render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    const drawerLayout = container.firstChild as HTMLElement;
    expect(drawerLayout).toHaveAttribute("data-layout", "drawer");
    expect(drawerLayout.className).toContain("min-h-0");
    expect(drawerLayout.className).not.toContain("h-screen");
    expect(
      screen.getByPlaceholderText("Fale com a Teller")
    ).toBeInTheDocument();
  });

  it("resolves the drawer thread only when the drawer opens", async () => {
    const { rerender } = render(
      <AgentChatPage api="/api/teller-agent" isOpen={false} />
    );

    expect(global.fetch).not.toHaveBeenCalled();

    rerender(<AgentChatPage api="/api/teller-agent" isOpen />);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/teller-agent/threads/resolve",
        expect.objectContaining({
          body: JSON.stringify({ entrypoint: "drawer" }),
        })
      );
    });
  });

  it("creates and activates a new thread from Nova conversa", async () => {
    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(3);
    });

    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          thread: { ...mockThread, id: "thread-new" },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [],
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            id: "boot-new",
            role: "assistant",
            parts: [{ type: "text", text: "Nova conversa iniciada" }],
          },
        ],
      });

    fireEvent.click(
      screen.getByRole("button", { name: "Abrir ações rápidas" })
    );
    fireEvent.click(screen.getByRole("button", { name: /Nova conversa/i }));

    expect(
      await screen.findByText("Nova conversa iniciada")
    ).toBeInTheDocument();
    expect((global.fetch as jest.Mock).mock.calls[3]?.[0]).toBe(
      "/api/teller-agent/threads"
    );
    expect((global.fetch as jest.Mock).mock.calls[4]?.[0]).toBe(
      "/api/teller-agent?threadId=thread-new"
    );
  });

  it("lists history and hydrates the selected conversation", async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ thread: mockThread, created: false }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            id: "old-message",
            role: "assistant",
            parts: [{ type: "text", text: "Conversa atual" }],
          },
        ],
      }) as jest.Mock;

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(await screen.findByText("Conversa atual")).toBeInTheDocument();

    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          threads: [
            { ...mockThread, id: "thread-1", title: "Atual" },
            { ...mockThread, id: "thread-old", title: "Anterior" },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          thread: { ...mockThread, id: "thread-old", title: "Anterior" },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            id: "selected-message",
            role: "assistant",
            parts: [{ type: "text", text: "Mensagem anterior" }],
          },
        ],
      });

    fireEvent.click(
      screen.getByRole("button", { name: "Abrir ações rápidas" })
    );
    fireEvent.click(screen.getByRole("button", { name: /Histórico/i }));

    await screen.findByRole("button", { name: "Fechar histórico" });
    expect(
      screen.queryByPlaceholderText("Fale com a Teller")
    ).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: /Anterior/i }));

    expect(await screen.findByText("Mensagem anterior")).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText("Fale com a Teller")
    ).toBeInTheDocument();
  });

  it("keeps the current conversation visible when history selection fails", async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ thread: mockThread, created: false }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            id: "current-message",
            role: "assistant",
            parts: [{ type: "text", text: "Ainda estou aqui" }],
          },
        ],
      }) as jest.Mock;

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(await screen.findByText("Ainda estou aqui")).toBeInTheDocument();

    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          threads: [{ ...mockThread, id: "thread-old", title: "Anterior" }],
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ success: false }),
      });

    fireEvent.click(
      screen.getByRole("button", { name: "Abrir ações rápidas" })
    );
    fireEvent.click(screen.getByRole("button", { name: /Histórico/i }));

    expect(
      await screen.findByRole("button", { name: "Fechar histórico" })
    ).toBeInTheDocument();
    expect(screen.queryByText("Ainda estou aqui")).not.toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText("Fale com a Teller")
    ).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: /Anterior/i }));

    expect(
      screen.getByRole("button", { name: /Anterior/i })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Fechar histórico" }));

    expect(await screen.findByText("Ainda estou aqui")).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText("Fale com a Teller")
    ).toBeInTheDocument();
  });
});
