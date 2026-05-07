import React from "react";
import { act, render, screen } from "@testing-library/react";
import {
  TellerAgentStreamingIndicator,
  useTellerAgentStreamingIndicator,
} from "./teller-agent-streaming-indicator";

type TestMessage = {
  id: string;
  role: "user" | "assistant";
  parts?: Array<Record<string, unknown>>;
};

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
        }) => {
          const cleanedProps = { ...props } as Record<string, unknown>;
          delete cleanedProps.initial;
          delete cleanedProps.animate;
          delete cleanedProps.exit;
          delete cleanedProps.transition;

          return React.createElement(
            typeof key === "string" ? key : "div",
            cleanedProps as React.HTMLAttributes<HTMLDivElement>,
            children
          );
        },
    }
  ),
}));

jest.mock("@/components/ai-elements/shimmer", () => ({
  Shimmer: ({ children }: { children: string }) => (
    <span data-testid="shimmer">{children}</span>
  ),
}));

function renderIndicator({
  messages = [],
  status = "ready",
  generationRunId = 0,
  messageStartIndex = 0,
}: {
  messages?: TestMessage[];
  status?: string;
  generationRunId?: number;
  messageStartIndex?: number;
} = {}) {
  return render(
    <TellerAgentIndicatorTestHarness
      messages={messages}
      status={status}
      generationRunId={generationRunId}
      messageStartIndex={messageStartIndex}
    />
  );
}

describe("TellerAgentStreamingIndicator", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("shows Pensando while waiting before first text", () => {
    jest.useFakeTimers();
    const { rerender } = renderIndicator();

    rerender(
      <TellerAgentIndicatorTestHarness
        generationRunId={1}
        messages={[]}
        status="ready"
      />
    );

    expect(
      screen.queryByTestId("teller-agent-progress")
    ).not.toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(700);
    });

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Pensando"
    );
    expect(screen.getByTestId("shimmer")).toHaveTextContent("Pensando");
  });

  it("hides active text and shows Pensando during a real streaming pause", () => {
    jest.useFakeTimers();
    const { rerender } = renderIndicator();
    const streamingTextMessages: TestMessage[] = [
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
    ];

    rerender(
      <TellerAgentIndicatorTestHarness
        generationRunId={1}
        messages={streamingTextMessages}
        status="streaming"
      />
    );

    expect(
      screen.queryByTestId("teller-agent-progress")
    ).not.toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(700);
    });

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Pensando"
    );
  });

  it("does not show Pensando once the latest text part is done", () => {
    jest.useFakeTimers();
    const { rerender } = renderIndicator();

    rerender(
      <TellerAgentIndicatorTestHarness
        generationRunId={1}
        messages={[
          {
            id: "a1",
            role: "assistant",
            parts: [{ type: "text", text: "Resposta pronta.", state: "done" }],
          },
        ]}
        status="streaming"
      />
    );

    act(() => {
      jest.advanceTimersByTime(700);
    });

    expect(
      screen.queryByTestId("teller-agent-progress")
    ).not.toBeInTheDocument();
  });

  it("shows get_user_data labels one at a time", () => {
    const { rerender } = renderIndicator();

    rerender(
      <TellerAgentIndicatorTestHarness
        generationRunId={1}
        messages={[
          {
            id: "a1",
            role: "assistant",
            parts: [
              {
                type: "tool-get_user_data",
                state: "input-available",
                toolCallId: "tool-1",
              },
            ],
          },
        ]}
        status="streaming"
      />
    );

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Consultando seus dados financeiros"
    );

    rerender(
      <TellerAgentIndicatorTestHarness
        generationRunId={1}
        messages={[
          {
            id: "a1",
            role: "assistant",
            parts: [
              {
                type: "tool-get_user_data",
                state: "output-available",
                toolCallId: "tool-1",
              },
            ],
          },
        ]}
        status="streaming"
      />
    );

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Dados financeiros carregados"
    );
  });

  it("keeps terminal tool labels locked for 1000ms while generation is active", () => {
    jest.useFakeTimers();
    const { rerender } = renderIndicator();

    rerender(
      <TellerAgentIndicatorTestHarness
        generationRunId={1}
        messages={[
          {
            id: "a1",
            role: "assistant",
            parts: [
              {
                type: "tool-get_user_data",
                state: "output-available",
                toolCallId: "tool-1",
              },
            ],
          },
        ]}
        status="streaming"
      />
    );

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Dados financeiros carregados"
    );

    act(() => {
      jest.advanceTimersByTime(999);
    });

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Dados financeiros carregados"
    );

    act(() => {
      jest.advanceTimersByTime(1);
    });

    expect(
      screen.queryByTestId("teller-agent-progress")
    ).not.toBeInTheDocument();
  });

  it("clears the indicator immediately when the stream is ready", () => {
    const { rerender } = renderIndicator();
    const messages: TestMessage[] = [
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-get_user_data",
            state: "output-available",
            toolCallId: "tool-1",
          },
        ],
      },
    ];

    rerender(
      <TellerAgentIndicatorTestHarness
        generationRunId={1}
        messages={messages}
        status="streaming"
      />
    );

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Dados financeiros carregados"
    );

    rerender(
      <TellerAgentIndicatorTestHarness
        generationRunId={1}
        messages={messages}
        status="ready"
      />
    );

    expect(
      screen.queryByTestId("teller-agent-progress")
    ).not.toBeInTheDocument();
  });

  it("lets a new running tool interrupt an existing terminal lock", () => {
    const { rerender } = renderIndicator();

    rerender(
      <TellerAgentIndicatorTestHarness
        generationRunId={1}
        messages={[
          {
            id: "a1",
            role: "assistant",
            parts: [
              {
                type: "tool-get_user_data",
                state: "output-available",
                toolCallId: "tool-1",
              },
              {
                type: "tool-web_search",
                state: "input-available",
                toolCallId: "tool-2",
              },
            ],
          },
        ]}
        status="streaming"
      />
    );

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Buscando informações na internet"
    );
  });

  it("uses fallback labels for unknown tools", () => {
    const { rerender } = renderIndicator();

    rerender(
      <TellerAgentIndicatorTestHarness
        generationRunId={1}
        messages={[
          {
            id: "a1",
            role: "assistant",
            parts: [
              {
                type: "tool-unknown",
                state: "output-error",
                toolCallId: "tool-1",
              },
            ],
          },
        ]}
        status="streaming"
      />
    );

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Não consegui executar a ferramenta"
    );
  });

  it("uses internet labels for Firecrawl tools", () => {
    const { rerender } = renderIndicator();

    rerender(
      <TellerAgentIndicatorTestHarness
        generationRunId={1}
        messages={[
          {
            id: "a1",
            role: "assistant",
            parts: [
              {
                type: "tool-firecrawl_search",
                state: "input-available",
                toolCallId: "tool-1",
              },
            ],
          },
        ]}
        status="streaming"
      />
    );

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Buscando informações na internet"
    );
  });

  it("ignores tool labels before the current message start index", () => {
    const { rerender } = renderIndicator();

    rerender(
      <TellerAgentIndicatorTestHarness
        generationRunId={1}
        messageStartIndex={1}
        messages={[
          {
            id: "a1",
            role: "assistant",
            parts: [
              {
                type: "tool-get_user_data",
                state: "output-available",
                toolCallId: "old-tool",
              },
            ],
          },
          {
            id: "u1",
            role: "user",
            parts: [{ type: "text", text: "Nova pergunta" }],
          },
        ]}
        status="streaming"
      />
    );

    expect(
      screen.queryByText("Dados financeiros carregados")
    ).not.toBeInTheDocument();
  });

  it("clears a terminal lock on generationRunId change and can show fresh idle progress", () => {
    jest.useFakeTimers();
    const { rerender } = renderIndicator();

    rerender(
      <TellerAgentIndicatorTestHarness
        generationRunId={1}
        messages={[
          {
            id: "a1",
            role: "assistant",
            parts: [
              {
                type: "tool-get_user_data",
                state: "output-available",
                toolCallId: "tool-1",
              },
            ],
          },
        ]}
        status="streaming"
      />
    );

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Dados financeiros carregados"
    );

    rerender(
      <TellerAgentIndicatorTestHarness
        generationRunId={2}
        messages={[]}
        status="streaming"
      />
    );

    expect(
      screen.queryByTestId("teller-agent-progress")
    ).not.toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(700);
    });

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Pensando"
    );
  });

  it("clears the indicator immediately when the stream errors", () => {
    const { rerender } = renderIndicator();
    const messages: TestMessage[] = [
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-get_user_data",
            state: "input-available",
            toolCallId: "tool-1",
          },
        ],
      },
    ];

    rerender(
      <TellerAgentIndicatorTestHarness
        generationRunId={1}
        messages={messages}
        status="streaming"
      />
    );

    expect(screen.getByTestId("teller-agent-progress")).toHaveTextContent(
      "Consultando seus dados financeiros"
    );

    rerender(
      <TellerAgentIndicatorTestHarness
        generationRunId={1}
        messages={messages}
        status="error"
      />
    );

    expect(
      screen.queryByTestId("teller-agent-progress")
    ).not.toBeInTheDocument();
  });
});

function TellerAgentIndicatorTestHarness({
  messages = [],
  status = "ready",
  generationRunId = 0,
  messageStartIndex = 0,
}: {
  messages?: TestMessage[];
  status?: string;
  generationRunId?: number;
  messageStartIndex?: number;
}) {
  const label = useTellerAgentStreamingIndicator({
    messages,
    status,
    generationRunId,
    messageStartIndex,
  });

  return <TellerAgentStreamingIndicator label={label} />;
}
