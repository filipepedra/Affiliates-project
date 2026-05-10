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
  }: {
    title?: string;
    type: string;
    state: string;
  }) => (
    <div>
      {title ?? type} {state}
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
  });

  it("auto-selects the most recent conversation and updates the URL", async () => {
    render(<AdminTellerAgentConversationsPage />);

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith(
        "/admin/teller-agent/conversas?threadId=thread-1"
      );
    });
  });

  it("reloads filters and renders read-only markdown messages without send controls", () => {
    searchParams = new URLSearchParams("threadId=thread-1");
    detailHookMock.mockReturnValue({
      data: {
        ...listData.conversations[0],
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
                input: { query: "Selic" },
                output: { ok: true },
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

    fireEvent.change(screen.getByLabelText("Usuário"), {
      target: { value: "ana" },
    });

    expect(listHookMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: "ana" })
    );
    const messages = within(screen.getByTestId("conversation-messages"));
    expect(messages.getByText("Oi **Teller**")).toBeInTheDocument();
    expect(messages.getByText("Raciocínio")).toBeInTheDocument();
    expect(
      messages.getByText("Vou consultar os dados antes de responder.")
    ).toBeInTheDocument();
    expect(messages.getByText("web_search output-available")).toBeInTheDocument();
    expect(messages.getByText(JSON.stringify({ query: "Selic" }))).toBeInTheDocument();
    expect(messages.getByText(JSON.stringify({ ok: true }))).toBeInTheDocument();
    expect(messages.getByText("Olá, Ana")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /enviar/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("textbox", { name: /mensagem/i })
    ).not.toBeInTheDocument();
  });
});
