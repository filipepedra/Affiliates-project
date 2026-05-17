import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import AdminTellerAgentConversationsPage from "./page";
import {
  useAdminTellerAgentConversationDetail,
  useAdminTellerAgentConversations,
} from "@/hooks/use-admin-teller-agent-conversations";
import { useAdminUserSelection } from "@/hooks/use-admin-user-selection";

const replaceMock = jest.fn();
let searchParams = new URLSearchParams();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
  usePathname: () => "/admin/teller-agent/conversas",
  useSearchParams: () => searchParams,
}));

jest.mock("@/hooks/use-admin-teller-agent-conversations", () => ({
  useAdminTellerAgentConversations: jest.fn(),
  useAdminTellerAgentConversationDetail: jest.fn(),
}));

jest.mock("@/hooks/use-admin-user-selection", () => ({
  useAdminUserSelection: jest.fn(),
}));

jest.mock("@/components/teller-agent-chart-card", () => {
  const actual = jest.requireActual("@/components/teller-agent-chart-card");

  return {
    ...actual,
    TellerAgentChartCard: ({ payload }: { payload: { title: string } }) => (
      <div data-testid="teller-agent-chart-card">{payload.title}</div>
    ),
  };
});

jest.mock("@/components/ai-elements/message", () => ({
  Message: ({
    children,
    from,
  }: {
    children: React.ReactNode;
    from: string;
  }) => <div data-from={from}>{children}</div>,
  MessageContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  MessageResponse: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock("@/components/ai-elements/reasoning", () => ({
  Reasoning: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="reasoning">{children}</div>
  ),
  ReasoningContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  ReasoningTrigger: ({
    getThinkingMessage,
  }: {
    getThinkingMessage: () => React.ReactNode;
  }) => <div>{getThinkingMessage()}</div>,
}));

jest.mock("@/components/ai-elements/tool", () => ({
  Tool: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="tool">{children}</div>
  ),
  ToolContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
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
      {title ?? type} {state}
      {isInteractive ? <span data-testid="tool-chevron">chevron</span> : null}
    </div>
  ),
  ToolInput: ({ input }: { input: unknown }) => (
    <div>{JSON.stringify(input)}</div>
  ),
  ToolOutput: ({ output }: { output: unknown }) => (
    <div>{JSON.stringify(output)}</div>
  ),
}));

const listHookMock = useAdminTellerAgentConversations as jest.Mock;
const detailHookMock = useAdminTellerAgentConversationDetail as jest.Mock;
const adminUserSelectionHookMock = useAdminUserSelection as jest.Mock;

const listData = {
  conversations: [
    {
      threadId: "thread-1",
      userId: "user-1",
      userName: "Ana",
      userEmail: "ana@example.com",
      title: "Nova conversa",
      createdAt: "2026-05-01T10:00:00.000Z",
      updatedAt: "2026-05-01T10:01:00.000Z",
      latestActivityAt: "2026-05-01T10:01:00.000Z",
      messageCount: 2,
      userMessageCount: 1,
      lastUserMessagePreview: "Oi **Teller**",
    },
  ],
  pagination: { page: 1, pageSize: 50, total: 1, totalPages: 1 },
  filters: { periodDays: 90, search: "", threadId: "" },
};

describe("AdminTellerAgentConversationsPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    searchParams = new URLSearchParams();
    listHookMock.mockReturnValue({
      data: listData,
      isLoading: false,
      isError: false,
    });
    detailHookMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
    });
    adminUserSelectionHookMock.mockReturnValue({
      visibleUsers: [],
      selectedUserId: null,
      selectedUser: null,
      searchValue: "",
      setSearchValue: jest.fn(),
      setSelectedUserId: jest.fn(),
      isInitialLoading: false,
      isSearchingUsers: false,
      showSearchEmptyState: false,
      initialLoadError: null,
      searchError: null,
      invalidUrlUserMessage: null,
    });
  });

  it("auto-selects the most recent conversation and updates the URL", async () => {
    render(<AdminTellerAgentConversationsPage />);

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith(
        "/admin/teller-agent/conversas?threadId=thread-1"
      );
    });
  });

  it("preserves a deep-linked thread when it is outside the current list page", async () => {
    searchParams = new URLSearchParams("threadId=historical-thread");

    render(<AdminTellerAgentConversationsPage />);

    await waitFor(() => {
      expect(detailHookMock).toHaveBeenCalledWith("historical-thread");
    });
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("reloads filters and renders read-only markdown messages without send controls", () => {
    searchParams = new URLSearchParams("threadId=thread-1");
    detailHookMock.mockReturnValue({
      data: {
        ...listData.conversations[0],
        pagination: { limit: 200, hasMore: false, nextBeforeMessageId: null },
        messages: [
          {
            id: "m1",
            role: "user",
            text: "Oi **Teller**",
            createdAt: "2026-05-01T10:00:00.000Z",
          },
          {
            id: "m2",
            role: "assistant",
            text: "Olá, Ana",
            parts: [
              {
                type: "reasoning",
                state: "done",
                text: "Vou consultar os dados antes de responder.",
              },
              {
                type: "tool-firecrawl_search",
                state: "output-available",
                input: {
                  redacted: true,
                  reason:
                    "Payload ocultado na visão administrativa para evitar exposição de dados sensíveis.",
                  summary: { type: "object", keys: ["query"] },
                },
                output: {
                  redacted: true,
                  reason:
                    "Payload ocultado na visão administrativa para evitar exposição de dados sensíveis.",
                  summary: { type: "object", keys: ["ok"] },
                },
              },
              { type: "text", text: "Olá, Ana" },
            ],
            createdAt: "2026-05-01T10:01:00.000Z",
          },
        ],
      },
      isLoading: false,
      isError: false,
    });

    render(<AdminTellerAgentConversationsPage />);

    const messages = within(screen.getByTestId("conversation-messages"));
    expect(messages.getByText("Oi **Teller**")).toBeInTheDocument();
    expect(messages.getByText("Raciocínio")).toBeInTheDocument();
    expect(
      messages.getByText("Vou consultar os dados antes de responder.")
    ).toBeInTheDocument();
    expect(
      messages.getByText("Buscar na web output-available")
    ).toBeInTheDocument();
    expect(messages.getAllByText(/redacted/)).toHaveLength(2);
    expect(messages.getByText(/"keys":\["query"\]/)).toBeInTheDocument();
    expect(messages.getByText(/"keys":\["ok"\]/)).toBeInTheDocument();
    expect(messages.getByText("Olá, Ana")).toBeInTheDocument();
    expect(messages.getByTestId("tool-chevron")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /enviar/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("textbox", { name: /mensagem/i })
    ).not.toBeInTheDocument();
  });

  it("renders build_chart tool parts as both the full tool card and shared chart card", () => {
    searchParams = new URLSearchParams("threadId=thread-1");
    detailHookMock.mockReturnValue({
      data: {
        ...listData.conversations[0],
        pagination: { limit: 200, hasMore: false, nextBeforeMessageId: null },
        messages: [
          {
            id: "m-chart",
            role: "assistant",
            text: "",
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                output: {
                  type: "line",
                  title: "Gastos por mês",
                  xAxisLabel: "Mês",
                  valueFormat: "currency",
                  series: [{ key: "expenses", label: "Gastos" }],
                  defaultPeriodKey: "3m",
                  periods: [
                    {
                      key: "3m",
                      label: "3 meses",
                      data: [
                        {
                          x: "Jan",
                          values: [{ key: "expenses", value: 120 }],
                        },
                      ],
                    },
                  ],
                },
              },
            ],
            createdAt: "2026-05-01T10:01:00.000Z",
          },
        ],
      },
      isLoading: false,
      isError: false,
    });

    render(<AdminTellerAgentConversationsPage />);

    const messages = within(screen.getByTestId("conversation-messages"));
    expect(messages.getByTestId("teller-agent-chart-card")).toBeInTheDocument();
    expect(messages.getByText("Gastos por mês")).toBeInTheDocument();
    expect(
      messages.getByText("Gerar gráfico output-available")
    ).toBeInTheDocument();
    expect(messages.getByTestId("tool-chevron")).toBeInTheDocument();
  });

  it("renders a load older messages button when detail pagination has more", () => {
    const loadOlderMessages = jest.fn();
    searchParams = new URLSearchParams("threadId=thread-1");
    detailHookMock.mockReturnValue({
      data: {
        ...listData.conversations[0],
        pagination: { limit: 200, hasMore: true, nextBeforeMessageId: "m1" },
        messages: [
          {
            id: "m1",
            role: "user",
            text: "Mensagem recente",
            createdAt: "2026-05-01T10:00:00.000Z",
          },
        ],
      },
      isLoading: false,
      isError: false,
      isLoadingOlderMessages: false,
      loadOlderMessages,
    });

    render(<AdminTellerAgentConversationsPage />);

    fireEvent.click(
      screen.getByRole("button", { name: "Carregar mensagens anteriores" })
    );

    expect(loadOlderMessages).toHaveBeenCalledTimes(1);
  });
});
