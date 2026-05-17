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
const mockToast = jest.fn();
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
let mockInitialMessages: MockChatMessage[] = [];
const mockThread = {
  id: "thread-1",
  title: "Nova conversa",
  createdAt: "2026-04-24T12:00:00.000Z",
  updatedAt: "2026-04-24T12:00:00.000Z",
  metadata: { active: true },
};
type MockFetchResponse = {
  ok: boolean;
  json: () => Promise<unknown>;
};
type PendingBootstrapResponse = MockFetchResponse;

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
      const sendMessage = React.useCallback(
        ({ text }: { text: string }) => {
          mockSendMessage({ text });

          if (mockSendMessageImpl) {
            const result = mockSendMessageImpl({ text });

            if (Array.isArray(result)) {
              setMessages(result as typeof mockInitialMessages);
            }

            return result;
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
        },
        [setMessages]
      );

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
  useReducedMotion: () => false,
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

jest.mock("@/hooks/use-toast", () => ({
  useToast: () => ({
    toast: mockToast,
  }),
}));

jest.mock("recharts", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require("react") as typeof import("react");

  const createElement = (testId: string) => {
    function RechartsMockComponent({
      children,
      data,
      dataKey,
      layout,
      stackId,
      type,
    }: {
      children?: ReactNode;
      data?: unknown[];
      dataKey?: string;
      layout?: string;
      stackId?: string;
      type?: string;
    }) {
      return (
        <div
          data-testid={dataKey ? `${testId}-${dataKey}` : testId}
          data-axis-type={type}
          data-chart-data={data ? JSON.stringify(data) : undefined}
          data-layout={layout}
          data-stack-id={stackId}
        >
          {children}
        </div>
      );
    }

    RechartsMockComponent.displayName = `RechartsMock(${testId})`;

    return RechartsMockComponent;
  };

  return {
    Bar: createElement("chart-series"),
    BarChart: createElement("chart-primitive-bar"),
    CartesianGrid: createElement("chart-grid"),
    Line: createElement("chart-series"),
    LineChart: createElement("chart-primitive-line"),
    ResponsiveContainer: ({ children }: { children: ReactNode }) => (
      <div data-testid="chart-responsive-container">{children}</div>
    ),
    Tooltip: createElement("chart-tooltip"),
    XAxis: createElement("chart-x-axis"),
    YAxis: createElement("chart-y-axis"),
  };
});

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
    isInteractive = true,
  }: {
    title?: string;
    type: string;
    state: string;
    isInteractive?: boolean;
  }) => (
    <div>
      {title ?? `${type} ${state}`}
      {isInteractive ? <span data-testid="tool-chevron">chevron</span> : null}
    </div>
  ),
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

jest.mock("@/hooks/use-user-chat-tool-debug-mode", () => {
  const actual = jest.requireActual("@/hooks/use-user-chat-tool-debug-mode");

  return {
    ...actual,
    useUserChatToolDebugMode: jest.fn(() => "summary"),
  };
});

import {
  getUserChatToolDebugModeForHostname,
  useUserChatToolDebugMode,
} from "@/hooks/use-user-chat-tool-debug-mode";
import { TELLER_AGENT_ANALYTICS } from "@/lib/analytics/teller-agent-events";
import type {
  CartesianChartPayload,
  TellerAgentChartPayload,
} from "@/lib/teller-agent/chart-payload";
import { AgentChatPage } from "./agent-chat-page";

const mockUseUserChatToolDebugMode =
  useUserChatToolDebugMode as jest.MockedFunction<
    typeof useUserChatToolDebugMode
  >;

const chartPayload: TellerAgentChartPayload = {
  type: "line",
  title: "Gastos por mês",
  xAxisLabel: "Mês",
  valueFormat: "currency",
  series: [
    { key: "expenses", label: "Gastos", color: "#2563eb" },
    { key: "income", label: "Entradas", color: "#16a34a" },
  ],
  defaultPeriodKey: "last_3_months",
  periods: [
    {
      key: "last_3_months",
      label: "3 meses",
      data: [
        {
          x: "Jan",
          values: [
            { key: "expenses", value: 1000 },
            { key: "income", value: 1500 },
          ],
        },
        {
          x: "Fev",
          values: [
            { key: "expenses", value: 800 },
            { key: "income", value: 1700 },
          ],
        },
      ],
    },
    {
      key: "last_6_months",
      label: "6 meses",
      data: [
        {
          x: "Nov",
          values: [
            { key: "expenses", value: 600 },
            { key: "income", value: 1200 },
          ],
        },
        {
          x: "Dez",
          values: [
            { key: "expenses", value: 700 },
            { key: "income", value: 1300 },
          ],
        },
      ],
    },
  ],
};

function toRenderedChartData(period: CartesianChartPayload["periods"][number]) {
  return period.data.map(row => ({
    __x: row.x,
    ...Object.fromEntries(row.values.map(value => [value.key, value.value])),
  }));
}

function createChartMessage(layoutPayload: unknown = chartPayload) {
  return {
    id: "message-chart",
    role: "assistant",
    parts: [
      {
        type: "text",
        text: "Aqui está a evolução dos seus gastos.",
      },
      {
        type: "tool-build_chart",
        state: "output-available",
        input: layoutPayload,
        output: layoutPayload,
      },
    ],
  };
}

function mockResolvedThreadFetch(messages: unknown[] = []) {
  global.fetch = jest
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ thread: mockThread, messages, created: false }),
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
    mockInitialMessages = [];
    mockUseUserChatToolDebugMode.mockReturnValue("summary");
    mockResolvedThreadFetch();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("hides completed tool progress one by one before revealing final assistant text", async () => {
    const existingMessage = {
      id: "existing-user",
      role: "user" as const,
      parts: [{ type: "text", text: "Mensagem anterior" }],
    };
    mockResolvedThreadFetch([existingMessage]);
    mockSendMessageImpl = () => {
      mockChatStatus = "streaming";

      return [
        existingMessage,
        {
          id: "assistant-tools",
          role: "assistant",
          parts: [
            { type: "tool-get_user_data", state: "output-available" },
            { type: "tool-firecrawl_search", state: "output-available" },
            { type: "tool-firecrawl_extract", state: "output-available" },
            { type: "text", text: "Aqui está a análise final." },
          ],
        },
      ];
    };

    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(
        screen.getByPlaceholderText("Fale com a Teller")
      ).not.toBeDisabled();
    });

    fireEvent.change(screen.getByPlaceholderText("Fale com a Teller"), {
      target: { value: "Analise meus dados" },
    });

    await waitFor(() => {
      expect(screen.getByTestId("submit-button")).toBeInTheDocument();
    });

    jest.useFakeTimers();

    await act(async () => {
      fireEvent.click(screen.getByTestId("submit-button"));
    });

    expect(mockSendMessage).toHaveBeenCalledWith({
      text: "Analise meus dados",
    });
    expect(mockSetMessages).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ id: "assistant-tools" }),
      ])
    );

    expect(await screen.findByText("Consultar dados")).toBeInTheDocument();
    expect(screen.getByText("Buscar na web")).toBeInTheDocument();
    expect(screen.getByText("Ler página")).toBeInTheDocument();
    expect(
      screen.queryByText("Aqui está a análise final.")
    ).not.toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(500);
    });

    expect(screen.queryByText("Consultar dados")).not.toBeInTheDocument();
    expect(screen.getByText("Buscar na web")).toBeInTheDocument();
    expect(screen.getByText("Ler página")).toBeInTheDocument();
    expect(
      screen.queryByText("Aqui está a análise final.")
    ).not.toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(80);
    });

    expect(screen.queryByText("Buscar na web")).not.toBeInTheDocument();
    expect(screen.getByText("Ler página")).toBeInTheDocument();
    expect(
      screen.queryByText("Aqui está a análise final.")
    ).not.toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(80);
    });

    expect(screen.queryByText("Ler página")).not.toBeInTheDocument();
    expect(screen.getByText("Aqui está a análise final.")).toBeInTheDocument();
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
      screen.getByRole("button", { name: "Microfone" })
    ).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText("Fale com a Teller")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Abrir ações rápidas" }).className
    ).toContain("bg-secondary");
    expect(container.innerHTML).toContain("rounded-[2rem] bg-secondary px-4");
  });

  it("shows unavailable warning toast for microphone", async () => {
    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    fireEvent.click(screen.getByRole("button", { name: "Microfone" }));

    expect(mockToast).toHaveBeenCalledWith({
      title: "Em breve",
      description: "Funcionalidade ainda não disponível",
      variant: "warning",
    });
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

  it("shows Iniciando while bootstrap is pending and clears it after bootstrap", async () => {
    let resolveBootstrap!: (value: MockFetchResponse) => void;
    const bootstrapPromise = new Promise<MockFetchResponse>(resolve => {
      resolveBootstrap = resolve;
    });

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
      .mockReturnValueOnce(bootstrapPromise) as jest.Mock;

    render(<AgentChatPage api="/api/teller-agent" />);

    const progress = await screen.findByTestId("teller-agent-progress");
    expect(progress).toHaveTextContent("Iniciando");

    await act(async () => {
      resolveBootstrap({
        ok: true,
        json: async () => [
          {
            id: "boot-1",
            role: "assistant",
            parts: [{ type: "text", text: "Oi, sou a Teller." }],
          },
        ],
      });
      await bootstrapPromise;
    });

    expect(await screen.findByText("Oi, sou a Teller.")).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.queryByTestId("teller-agent-progress")
      ).not.toBeInTheDocument();
    });
  });

  it("does not show Iniciando for hydrated threads with existing messages", async () => {
    mockResolvedThreadFetch([
      {
        id: "persisted-assistant",
        role: "assistant",
        parts: [{ type: "text", text: "Mensagem existente." }],
      },
    ]);

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(await screen.findByText("Mensagem existente.")).toBeInTheDocument();
    expect(screen.queryByText("Iniciando")).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("teller-agent-progress")
    ).not.toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("clears Iniciando when bootstrap fails", async () => {
    let resolveBootstrap!: (value: MockFetchResponse) => void;
    const bootstrapPromise = new Promise<MockFetchResponse>(resolve => {
      resolveBootstrap = resolve;
    });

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
      .mockReturnValueOnce(bootstrapPromise) as jest.Mock;

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(
      await screen.findByTestId("teller-agent-progress")
    ).toHaveTextContent("Iniciando");

    await act(async () => {
      resolveBootstrap({
        ok: false,
        json: async () => ({ success: false }),
      });
      await bootstrapPromise;
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("teller-agent-progress")
      ).not.toBeInTheDocument();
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
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch).not.toHaveBeenCalledWith(
      "/api/teller-agent/bootstrap",
      expect.anything()
    );
  });

  it("renders all Firecrawl tool parts with friendly labels", async () => {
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

    expect(await screen.findAllByText("Buscar na web")).toHaveLength(2);
    expect(screen.getByText("Ler página")).toBeInTheDocument();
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
      expect(global.fetch).toHaveBeenCalledTimes(2);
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
      expect((global.fetch as jest.Mock).mock.calls[3]?.[0]).toBe(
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
        screen.getByRole("button", { name: "Microfone" })
      ).toBeInTheDocument();
    });
  });

  it("keeps user chat tool debug in full mode for local hostnames", () => {
    expect(getUserChatToolDebugModeForHostname("localhost")).toBe("full");
    expect(getUserChatToolDebugModeForHostname("127.0.0.1")).toBe("full");
    expect(getUserChatToolDebugModeForHostname("::1")).toBe("full");
  });

  it("keeps user chat tool debug in summary mode for non-local hostnames and fallbacks", () => {
    expect(getUserChatToolDebugModeForHostname("app.example.test")).toBe(
      "summary"
    );
    expect(getUserChatToolDebugModeForHostname(undefined)).toBe("summary");
    expect(getUserChatToolDebugModeForHostname(null)).toBe("summary");
  });

  it("renders real Tool parts as expandable debug cards with payloads on local user chat", async () => {
    mockUseUserChatToolDebugMode.mockReturnValue("full");
    mockResolvedThreadFetch([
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

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(await screen.findByText("Consultar dados")).toBeInTheDocument();
    expect(screen.getByText(JSON.stringify({ rows: 1 }))).toBeInTheDocument();
    expect(
      screen.getByText(JSON.stringify({ query: "SELECT 1" }))
    ).toBeInTheDocument();
    expect(screen.getByTestId("tool-chevron")).toBeInTheDocument();
  });

  it("renders real Tool parts as non-expandable summaries without payloads on non-local user chat", async () => {
    mockUseUserChatToolDebugMode.mockReturnValue("summary");
    mockResolvedThreadFetch([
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

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(await screen.findByText("Consultar dados")).toBeInTheDocument();
    expect(
      screen.queryByText(JSON.stringify({ rows: 1 }))
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(JSON.stringify({ query: "SELECT 1" }))
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("tool-chevron")).not.toBeInTheDocument();
  });

  it("renders non-empty reasoning parts separately from progress", async () => {
    mockResolvedThreadFetch([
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
    ]);

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(await screen.findByText("Raciocínio")).toBeInTheDocument();
    expect(
      screen.getByText("Vou calcular a soma antes de responder.")
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("teller-agent-progress")
    ).not.toBeInTheDocument();
  });

  it("ignores empty reasoning parts", async () => {
    mockResolvedThreadFetch([
      {
        id: "a1",
        role: "assistant",
        parts: [
          { type: "reasoning", text: "   ", state: "done" },
          { type: "text", text: "Resposta pronta." },
        ],
      },
    ]);

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(await screen.findByText("Resposta pronta.")).toBeInTheDocument();
    expect(screen.queryByText("Raciocínio")).not.toBeInTheDocument();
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
      expect(
        screen.getByRole("button", { name: "Abrir ações rápidas" })
      ).not.toBeDisabled();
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

    fireEvent.click(screen.getByRole("button", { name: /Câmera/i }));

    expect(mockToast).toHaveBeenCalledWith({
      title: "Em breve",
      description: "Funcionalidade ainda não disponível",
      variant: "warning",
    });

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
      expect(screen.getByTestId("quick-actions-trigger")).not.toBeDisabled();
    });

    const getTrigger = () => screen.getByTestId("quick-actions-trigger");
    const getIcon = () => screen.getByTestId("quick-actions-trigger-icon");

    expect(getTrigger()).toHaveAttribute("data-state", "closed");
    expect(getIcon()).toHaveAttribute("data-state", "closed");

    fireEvent.click(getTrigger());

    await waitFor(() => {
      expect(getTrigger()).toHaveAttribute("data-state", "open");
      expect(getIcon()).toHaveAttribute("data-state", "open");
    });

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
      expect(global.fetch).toHaveBeenCalledTimes(2);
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
    expect((global.fetch as jest.Mock).mock.calls[2]?.[0]).toBe(
      "/api/teller-agent/threads"
    );
    expect((global.fetch as jest.Mock).mock.calls[3]?.[0]).toBe(
      "/api/teller-agent?threadId=thread-new"
    );
  });

  it("closes the quick actions menu when the new thread starts showing progress", async () => {
    let resolveCreateThread: (value: MockFetchResponse) => void = () => {
      throw new Error("Expected pending create thread request");
    };
    let resolveHydration: (value: MockFetchResponse) => void = () => {
      throw new Error("Expected pending hydration request");
    };

    render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    (global.fetch as jest.Mock)
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveCreateThread = resolve;
          })
      )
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
    expect(screen.getByTestId("quick-actions-popover")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Nova conversa/i }));

    expect(screen.getByTestId("quick-actions-popover")).toBeInTheDocument();
    expect((global.fetch as jest.Mock).mock.calls[2]?.[0]).toBe(
      "/api/teller-agent/threads"
    );

    await act(async () => {
      resolveCreateThread({
        ok: true,
        json: async () => ({
          thread: { ...mockThread, id: "thread-new" },
        }),
      });
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("quick-actions-popover")
      ).not.toBeInTheDocument();
      expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
        "Iniciando"
      );
    });

    await act(async () => {
      resolveHydration({
        ok: true,
        json: async () => [],
      });
    });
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

  it("renders a persisted tool-build_chart part as a chart card", async () => {
    mockResolvedThreadFetch([createChartMessage()]);

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(
      await screen.findByText("Aqui está a evolução dos seus gastos.")
    ).toBeInTheDocument();
    expect(screen.getByTestId("teller-agent-chart-card")).toBeInTheDocument();
    expect(screen.getByText("Gastos por mês")).toBeInTheDocument();
    expect(screen.queryByTestId("chart-primitive-line")).toBeInTheDocument();
    expect(screen.queryByTestId("chart-series-expenses")).toBeInTheDocument();
    expect(screen.queryByText("tool-build_chart")).not.toBeInTheDocument();
  });

  it("falls back to the generic tool renderer for invalid persisted chart output", async () => {
    mockResolvedThreadFetch([
      createChartMessage({
        type: "line",
        title: "Gastos por mês",
        xAxisKey: "month",
        valueFormat: "currency",
        series: [{ key: "expenses", label: "Gastos" }],
        defaultPeriodKey: "last_3_months",
        periods: [
          {
            key: "last_3_months",
            label: "3 meses",
            data: [{ month: "Jan", expenses: 1000 }],
          },
        ],
      }),
    ]);

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(await screen.findByText("Gerar gráfico")).toBeInTheDocument();
    expect(
      screen.queryByTestId("teller-agent-chart-card")
    ).not.toBeInTheDocument();
  });

  it("falls back to the generic tool renderer for pending chart tool parts", async () => {
    mockResolvedThreadFetch([
      {
        id: "message-chart-pending",
        role: "assistant",
        parts: [
          {
            type: "tool-build_chart",
            state: "input-streaming",
            input: {},
          },
        ],
      },
    ]);

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(await screen.findByText("Gerar gráfico")).toBeInTheDocument();
    expect(
      screen.queryByTestId("teller-agent-chart-card")
    ).not.toBeInTheDocument();
  });

  it("switches periods from the preloaded datasets without sending or fetching", async () => {
    mockResolvedThreadFetch([createChartMessage()]);

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(
      await screen.findByTestId("chart-primitive-line")
    ).toBeInTheDocument();

    expect(screen.getByTestId("chart-primitive-line")).toHaveAttribute(
      "data-chart-data",
      JSON.stringify(toRenderedChartData(chartPayload.periods[0]))
    );

    const fetchCallsBeforeSwitch = (global.fetch as jest.Mock).mock.calls
      .length;

    fireEvent.click(screen.getByRole("button", { name: "6 meses" }));

    expect(screen.getByTestId("chart-primitive-line")).toHaveAttribute(
      "data-chart-data",
      JSON.stringify(toRenderedChartData(chartPayload.periods[1]))
    );
    expect(mockSendMessage).not.toHaveBeenCalled();
    expect(global.fetch).toHaveBeenCalledTimes(fetchCallsBeforeSwitch);
  });

  it("renders keyed chart values independently from series order", async () => {
    const shuffledValuesPayload: TellerAgentChartPayload = {
      ...chartPayload,
      periods: [
        {
          ...chartPayload.periods[0],
          data: chartPayload.periods[0].data.map(row => ({
            ...row,
            values: [...row.values].reverse(),
          })),
        },
      ],
    };

    mockResolvedThreadFetch([createChartMessage(shuffledValuesPayload)]);

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(
      await screen.findByTestId("chart-primitive-line")
    ).toBeInTheDocument();

    expect(screen.getByTestId("chart-primitive-line")).toHaveAttribute(
      "data-chart-data",
      JSON.stringify(toRenderedChartData(shuffledValuesPayload.periods[0]))
    );
  });

  it("toggles existing chart series locally", async () => {
    mockResolvedThreadFetch([createChartMessage()]);

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(
      await screen.findByTestId("chart-series-expenses")
    ).toBeInTheDocument();

    expect(screen.getByTestId("chart-series-expenses")).toBeInTheDocument();
    expect(screen.getByTestId("chart-series-income")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Alternar serie Gastos" })
    );

    expect(
      screen.queryByTestId("chart-series-expenses")
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("chart-series-income")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Alternar serie Gastos" })
    );

    expect(screen.getByTestId("chart-series-expenses")).toBeInTheDocument();
  });

  it("hides series visibility controls when the chart has a single series", async () => {
    mockResolvedThreadFetch([
      createChartMessage({
        ...chartPayload,
        series: [chartPayload.series[0]],
        periods: chartPayload.periods.map(period => ({
          ...period,
          data: period.data.map(row => ({
            ...row,
            values: row.values.filter(value => value.key === "expenses"),
          })),
        })),
      }),
    ]);

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(
      await screen.findByTestId("chart-series-expenses")
    ).toBeInTheDocument();

    expect(screen.getByTestId("chart-series-expenses")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByText("Gastos")).not.toBeInTheDocument();
  });

  it("renders horizontal bar charts by swapping category and value axes", async () => {
    mockResolvedThreadFetch([
      createChartMessage({
        ...chartPayload,
        type: "bar",
        orientation: "horizontal",
      }),
    ]);

    render(<AgentChatPage api="/api/teller-agent" />);

    expect(
      await screen.findByTestId("chart-primitive-bar")
    ).toBeInTheDocument();

    expect(screen.getByTestId("chart-primitive-bar")).toHaveAttribute(
      "data-layout",
      "vertical"
    );
    expect(screen.getByTestId("chart-x-axis")).toHaveAttribute(
      "data-axis-type",
      "number"
    );
    expect(screen.getByTestId("chart-y-axis-__x")).toHaveAttribute(
      "data-axis-type",
      "category"
    );
  });

  it("renders stacked bar charts in the drawer", async () => {
    mockResolvedThreadFetch([
      createChartMessage({ ...chartPayload, type: "stackedBar" }),
    ]);

    const { container } = render(<AgentChatPage api="/api/teller-agent" />);

    expect(
      await screen.findByTestId("teller-agent-chart-card")
    ).toBeInTheDocument();

    expect(container.firstChild).toHaveAttribute("data-layout", "drawer");
    expect(screen.getByTestId("teller-agent-chart-card")).toBeInTheDocument();
    expect(screen.getByTestId("chart-primitive-bar")).toBeInTheDocument();
    expect(screen.getByTestId("chart-series-expenses")).toHaveAttribute(
      "data-stack-id",
      "total"
    );
  });
});
