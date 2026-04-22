import { render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

const mockSetMessages = jest.fn();
const mockSendMessage = jest.fn();

jest.mock("@/app/globals.css", () => ({}));

jest.mock("@ai-sdk/react", () => ({
  useChat: () => ({
    messages: [],
    setMessages: mockSetMessages,
    sendMessage: mockSendMessage,
    status: "ready",
  }),
}));

jest.mock("ai", () => ({
  DefaultChatTransport: class DefaultChatTransport {
    api: string;

    constructor({ api }: { api: string }) {
      this.api = api;
    }
  },
}));

jest.mock("@/components/ai-elements/conversation", () => ({
  Conversation: ({
    children,
    className,
  }: {
    children: ReactNode;
    className?: string;
  }) => <div data-testid="conversation" className={className}>{children}</div>,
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

jest.mock("@/components/ai-elements/prompt-input", () => ({
  PromptInput: ({
    children,
    className,
  }: {
    children: ReactNode;
    className?: string;
  }) => <div data-testid="prompt-input" className={className}>{children}</div>,
  PromptInputBody: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  PromptInputTextarea: ({
    placeholder,
  }: {
    placeholder?: string;
  }) => <textarea placeholder={placeholder} />,
}));

jest.mock("@/components/ai-elements/tool", () => ({
  Tool: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ToolContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ToolHeader: () => <div />,
  ToolInput: () => <div />,
  ToolOutput: () => <div />,
}));

import { AgentChatPage } from "./agent-chat-page";

describe("AgentChatPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [],
    }) as jest.Mock;
  });

  it("uses page layout classes by default", async () => {
    const { container } = render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    const layout = container.firstChild as HTMLElement;
    expect(layout).toHaveAttribute("data-layout", "page");
    expect(layout.className).toContain("h-screen");
    expect(screen.getByTestId("prompt-input").className).toContain("mt-20");
  });

  it("uses drawer layout without page-height sizing", async () => {
    const { container } = render(
      <AgentChatPage api="/api/teller-agent" layout="drawer" />
    );

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    const layout = container.firstChild as HTMLElement;
    expect(layout).toHaveAttribute("data-layout", "drawer");
    expect(layout.className).toContain("min-h-0");
    expect(layout.className).not.toContain("h-screen");
    expect(screen.getByTestId("prompt-input").className).toContain("mt-6");
  });
});
