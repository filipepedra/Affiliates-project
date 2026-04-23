import React, { type ReactNode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockSetMessages = jest.fn();
const mockSendMessage = jest.fn();
const mockPosthogCapture = jest.fn();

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
  }: {
    children: ReactNode;
    className?: string;
  }) => (
    <div data-testid="conversation" className={className}>
      {children}
    </div>
  ),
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

jest.mock("@/components/ai-elements/tool", () => ({
  Tool: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ToolContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ToolHeader: () => <div />,
  ToolInput: () => <div />,
  ToolOutput: () => <div />,
}));

jest.mock("@/components/ui/textarea", () => ({
  Textarea: React.forwardRef<
    HTMLTextAreaElement,
    React.ComponentProps<"textarea">
  >(({ children, ...props }, ref) => (
    <textarea ref={ref} {...props}>
      {children}
    </textarea>
  )),
}));

jest.mock("@/components/ui/popover", () => {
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

jest.mock("@/components/ui/scroll-area", () => ({
  ScrollArea: React.forwardRef<
    HTMLDivElement,
    { children: ReactNode; className?: string }
  >(({ children, className }, ref) => (
    <div ref={ref} className={className}>
      <div data-radix-scroll-area-viewport="">{children}</div>
    </div>
  )),
}));

import { TELLER_AGENT_ANALYTICS } from "@/lib/analytics/teller-agent-events";
import { AgentChatPage } from "./agent-chat-page";

describe("AgentChatPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [],
    }) as jest.Mock;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("shows the neutral composer controls by default", async () => {
    const { container } = render(<AgentChatPage api="/api/teller-agent" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    const layout = container.firstChild as HTMLElement;
    expect(layout).toHaveAttribute("data-layout", "page");
    expect(layout.className).toContain("h-screen");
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
    render(<AgentChatPage api="/api/teller-agent" layout="drawer" />);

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

    expect(billingAction.compareDocumentPosition(splitExpensesAction)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );

    fireEvent.click(billingAction);

    expect(screen.getByDisplayValue("Cobrança")).toBeInTheDocument();
    expect(mockSendMessage).not.toHaveBeenCalled();
    expect(mockPosthogCapture).toHaveBeenCalledWith(
      TELLER_AGENT_ANALYTICS.composerOptionSelected,
      expect.objectContaining({ optionId: "billing", surface: "drawer" })
    );

    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Abrir ações rápidas/i }));
    fireEvent.click(screen.getByRole("button", { name: /Fazer PIX/i }));

    expect(screen.queryByDisplayValue("Fazer PIX")).not.toBeInTheDocument();
    expect(screen.getAllByText("Em breve")).toHaveLength(1);
    expect(mockPosthogCapture).not.toHaveBeenCalledWith(
      TELLER_AGENT_ANALYTICS.composerOptionSelected,
      expect.objectContaining({ optionId: "pix" })
    );
  });

  it("hydrates history defensively when the API returns a non-array payload", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ messages: [] }),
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
    expect(abortSignals[0]?.aborted).toBe(true);
  });

  it("keeps the quick-actions popover portalled on the page layout", async () => {
    render(<AgentChatPage api="/api/teller-agent" layout="page" />);

    await waitFor(() => {
      expect(mockSetMessages).toHaveBeenCalledWith([]);
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Abrir ações rápidas" })
    );

    expect(screen.getByTestId("quick-actions-popover")).toHaveAttribute(
      "data-portalled",
      "true"
    );
  });

  it("returns the quick-actions trigger to the plus state when the menu closes", async () => {
    render(<AgentChatPage api="/api/teller-agent" layout="drawer" />);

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

  it("keeps placeholder and layout parity across page and drawer surfaces", async () => {
    const { container, rerender } = render(
      <AgentChatPage api="/api/teller-agent" layout="drawer" />
    );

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

    rerender(<AgentChatPage api="/api/teller-agent" layout="page" />);

    const pageLayout = container.firstChild as HTMLElement;
    expect(pageLayout).toHaveAttribute("data-layout", "page");
    expect(pageLayout.className).toContain("h-screen");
    expect(
      screen.getByPlaceholderText("Fale com a Teller")
    ).toBeInTheDocument();
  });
});
