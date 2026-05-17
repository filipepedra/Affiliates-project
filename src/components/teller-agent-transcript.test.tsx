import type React from "react";
import { act, render, screen, within } from "@testing-library/react";
import { TellerAgentTranscript } from "./teller-agent-transcript";

jest.mock("@/components/ai-elements/message", () => ({
  Message: ({
    children,
    from,
    className,
  }: {
    children: React.ReactNode;
    from: string;
    className?: string;
  }) => (
    <div className={className} data-from={from} data-testid={`${from}-message`}>
      {children}
    </div>
  ),
  MessageContent: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => <div className={className}>{children}</div>,
  MessageResponse: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => <div className={className}>{children}</div>,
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
    className,
    icon,
    isInteractive = true,
  }: {
    title?: string;
    type: string;
    state: string;
    className?: string;
    icon?: React.ReactNode;
    isInteractive?: boolean;
  }) => (
    <div className={className} data-testid="tool-header">
      {icon ? <span data-testid="tool-icon">{icon}</span> : null}
      {title ?? type} {state}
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

jest.mock("@/components/teller-agent-chart-card", () => {
  const actual = jest.requireActual("@/components/teller-agent-chart-card");

  return {
    ...actual,
    TellerAgentChartCard: ({ payload }: { payload: { title: string } }) => (
      <div data-testid="teller-agent-chart-card">{payload.title}</div>
    ),
  };
});

jest.mock("framer-motion", () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  motion: {
    div: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  },
  useReducedMotion: () => false,
}));

const chartOutput = {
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
      data: [{ x: "Jan", values: [{ key: "expenses", value: 120 }] }],
    },
  ],
};

describe("TellerAgentTranscript", () => {
  it("renders text, reasoning, and generic tool summaries without debug payloads", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        messages={[
          { id: "m1", role: "user", text: "Oi Teller" },
          {
            id: "m2",
            role: "assistant",
            parts: [
              { type: "reasoning", state: "done", text: "Vou analisar." },
              {
                type: "tool-get_user_data",
                state: "output-available",
                input: { query: "SELECT 1" },
                output: { rows: 1 },
              },
              { type: "text", text: "Pronto." },
            ],
          },
        ]}
      />
    );

    expect(screen.getByText("Oi Teller")).toBeInTheDocument();
    expect(screen.getByText("Raciocínio")).toBeInTheDocument();
    expect(screen.getByText("Vou analisar.")).toBeInTheDocument();
    expect(
      screen.getByText("Consultar dados output-available")
    ).toBeInTheDocument();
    expect(screen.getByTestId("tool-icon")).toBeInTheDocument();
    expect(
      screen.queryByText(JSON.stringify({ query: "SELECT 1" }))
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(JSON.stringify({ rows: 1 }))
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("tool-chevron")).not.toBeInTheDocument();
    expect(screen.getByText("Pronto.")).toBeInTheDocument();
  });

  it("allows assistant markdown tables to use the full transcript width", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [{ type: "text", text: "| Data | Valor |\n| --- | --- |" }],
          },
        ]}
      />
    );

    const message = screen.getByTestId("assistant-message");
    expect(message).toHaveClass("max-w-full");
    expect(message.firstElementChild).toHaveClass(
      "group-[.is-assistant]:w-full"
    );
    expect(message.firstElementChild?.firstElementChild).toHaveClass(
      "[&_[data-streamdown=table-wrapper]]:w-full"
    );
  });

  it("adds compact top spacing only when a tool follows visible text", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              { type: "text", text: "Calculando:" },
              {
                type: "tool-get_user_data",
                state: "output-available",
                output: { rows: 1 },
              },
            ],
          },
        ]}
      />
    );

    expect(
      screen.getByText("Consultar dados output-available").parentElement
    ).toHaveClass("mt-4");
  });

  it("does not add top spacing when a tool is the first visible part", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              { type: "reasoning", state: "done", text: "   " },
              {
                type: "tool-get_user_data",
                state: "output-available",
                output: { rows: 1 },
              },
            ],
          },
        ]}
      />
    );

    expect(
      screen.getByText("Consultar dados output-available").parentElement
    ).not.toHaveClass("mt-2");
  });

  it("renders generic tool debug details in full mode", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="full"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-get_user_data",
                state: "output-available",
                input: { query: "SELECT 1" },
                output: { rows: 1 },
              },
            ],
          },
        ]}
      />
    );

    const transcript = within(screen.getByTestId("conversation-messages"));
    expect(
      transcript.getByText("Consultar dados output-available")
    ).toBeInTheDocument();
    expect(transcript.getByTestId("tool-icon")).toBeInTheDocument();
    expect(
      transcript.getByText(JSON.stringify({ query: "SELECT 1" }))
    ).toBeInTheDocument();
    expect(
      transcript.getByText(JSON.stringify({ rows: 1 }))
    ).toBeInTheDocument();
    expect(transcript.getByTestId("tool-header")).toHaveClass(
      "[&>div:first-child>*:last-child]:ml-auto",
      "[&>div:first-child]:flex-1"
    );
    expect(transcript.getByTestId("tool-chevron")).toBeInTheDocument();
  });

  it("renders valid build_chart output as both the tool card and shared chart card in persistent mode", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="full"
        toolDisplayMode="persistent_timeline"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                input: { title: "Gastos" },
                output: chartOutput,
              },
            ],
          },
        ]}
      />
    );

    expect(screen.getByTestId("teller-agent-chart-card")).toBeInTheDocument();
    expect(screen.getByText("Gastos por mês")).toBeInTheDocument();
    expect(
      screen.getByText("Gerar gráfico output-available")
    ).toBeInTheDocument();
    expect(
      screen.getByText(JSON.stringify({ title: "Gastos" }))
    ).toBeInTheDocument();
  });

  it("renders only the first valid build_chart card in one assistant response in transient mode", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="full"
        toolDisplayMode="transient_user_sequence"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                output: { error: true, message: "periods: Required" },
              },
              {
                type: "tool-build_chart",
                state: "output-available",
                output: chartOutput,
              },
              {
                type: "tool-build_chart",
                state: "output-available",
                output: { ...chartOutput, title: "Duplicado" },
              },
              { type: "text", text: "Resumo final." },
            ],
          },
        ]}
      />
    );

    expect(screen.getAllByTestId("teller-agent-chart-card")).toHaveLength(1);
    expect(screen.getByText("Gastos por mês")).toBeInTheDocument();
    expect(screen.queryByText("Duplicado")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Gerar gráfico output-available")
    ).not.toBeInTheDocument();
    expect(screen.getByText("Resumo final.")).toBeInTheDocument();
  });

  it("renders every build_chart tool call in persistent timeline mode", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="full"
        toolDisplayMode="persistent_timeline"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                output: { error: true, message: "periods: Required" },
              },
              {
                type: "tool-build_chart",
                state: "output-available",
                output: chartOutput,
              },
              {
                type: "tool-build_chart",
                state: "output-available",
                output: { ...chartOutput, title: "Duplicado" },
              },
            ],
          },
        ]}
      />
    );

    expect(screen.getByText("Gerar gráfico output-error")).toBeInTheDocument();
    expect(screen.getAllByText("Gerar gráfico output-available")).toHaveLength(
      2
    );
    expect(screen.getAllByTestId("teller-agent-chart-card")).toHaveLength(2);
    expect(screen.getByText("Gastos por mês")).toBeInTheDocument();
    expect(screen.getByText("Duplicado")).toBeInTheDocument();
  });

  it("deduplicates build_chart across assistant messages within one user turn in transient mode", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="full"
        toolDisplayMode="transient_user_sequence"
        messages={[
          { id: "m1", role: "user", text: "Faça um gráfico" },
          {
            id: "m2",
            role: "assistant",
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                output: chartOutput,
              },
              { type: "text", text: "Primeira análise." },
            ],
          },
          {
            id: "m3",
            role: "assistant",
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                output: { ...chartOutput, title: "Duplicado" },
              },
              { type: "text", text: "Segunda análise." },
            ],
          },
        ]}
      />
    );

    expect(screen.getAllByTestId("teller-agent-chart-card")).toHaveLength(1);
    expect(screen.getByText("Gastos por mês")).toBeInTheDocument();
    expect(screen.queryByText("Duplicado")).not.toBeInTheDocument();
  });

  it("renders one build_chart card per user turn in transient mode", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="full"
        toolDisplayMode="transient_user_sequence"
        messages={[
          { id: "m1", role: "user", text: "Faça um gráfico" },
          {
            id: "m2",
            role: "assistant",
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                output: chartOutput,
              },
            ],
          },
          { id: "m3", role: "user", text: "Faça outro gráfico" },
          {
            id: "m4",
            role: "assistant",
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                output: { ...chartOutput, title: "Gastos por categoria" },
              },
            ],
          },
        ]}
      />
    );

    expect(screen.getAllByTestId("teller-agent-chart-card")).toHaveLength(2);
    expect(screen.getByText("Gastos por mês")).toBeInTheDocument();
    expect(screen.getByText("Gastos por categoria")).toBeInTheDocument();
  });

  it("renders a chart from valid build_chart input when the stored output is a validation error", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                input: {
                  type: "area",
                  title: "Evolução mensal de gastos",
                  valueFormat: "currency",
                  defaultPeriodKey: "last6",
                  xAxisLabel: "Mês",
                  color: "#6366f1",
                  periods: [
                    {
                      key: "last6",
                      label: "Últimos 6 meses",
                      data: [
                        { x: "Jan", values: [{ key: "gastos", value: 100 }] },
                        { x: "Fev", values: [{ key: "gastos", value: 200 }] },
                        { x: "Mar", values: [{ key: "gastos", value: 150 }] },
                      ],
                    },
                  ],
                },
                output: { error: true, message: "series: Required" },
              },
            ],
          },
        ]}
      />
    );

    expect(screen.getByTestId("teller-agent-chart-card")).toBeInTheDocument();
    expect(screen.getByText("Evolução mensal de gastos")).toBeInTheDocument();
    expect(
      screen.queryByText("tool-build_chart output-available")
    ).not.toBeInTheDocument();
  });

  it("renders a horizontal bar chart from input when stored output rejected missing xAxisLabel", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                input: {
                  type: "bar",
                  title: "Gastos por categoria — abril/2026",
                  valueFormat: "currency",
                  defaultPeriodKey: "2026-04",
                  orientation: "horizontal",
                  centerMetric: "none",
                  series: [{ key: "total", label: "Gasto no mês" }],
                  periods: [
                    {
                      key: "2026-04",
                      label: "Abril/2026",
                      data: [
                        {
                          x: "Mercado",
                          values: [{ key: "total", value: 2485.39 }],
                        },
                      ],
                    },
                  ],
                },
                output: {
                  error: true,
                  message: "xAxisLabel: Required; centerMetric invalid",
                },
              },
            ],
          },
        ]}
      />
    );

    expect(screen.getByTestId("teller-agent-chart-card")).toBeInTheDocument();
    expect(
      screen.getByText("Gastos por categoria — abril/2026")
    ).toBeInTheDocument();
    expect(
      screen.queryByText("tool-build_chart output-available")
    ).not.toBeInTheDocument();
  });

  it("renders a radial chart from input when stored output rejected a missing label", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                input: {
                  type: "radial",
                  title: "Uso vs média mensal",
                  valueFormat: "currency",
                  defaultPeriodKey: "last_closed",
                  periods: [
                    {
                      key: "last_closed",
                      label: "Abril/2026 vs média 6m",
                      value: 8162.23,
                      maxValue: 9540.47,
                    },
                  ],
                },
                output: { error: true, message: "label: Required" },
              },
            ],
          },
        ]}
      />
    );

    expect(screen.getByTestId("teller-agent-chart-card")).toBeInTheDocument();
    expect(screen.getByText("Uso vs média mensal")).toBeInTheDocument();
    expect(
      screen.queryByText("tool-build_chart output-available")
    ).not.toBeInTheDocument();
  });

  it("renders a six-series stackedArea from input when stored output rejected the old series limit", () => {
    const series = Array.from({ length: 6 }, (_, index) => ({
      key: `categoria_${index}`,
      label: `Categoria ${index + 1}`,
    }));

    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                input: {
                  type: "stackedArea",
                  title: "Composição mensal por categoria",
                  valueFormat: "currency",
                  defaultPeriodKey: "last6",
                  xAxisLabel: "Mês",
                  series,
                  periods: [
                    {
                      key: "last6",
                      label: "Últimos 6 meses",
                      data: ["Jan", "Fev", "Mar"].map(month => ({
                        x: month,
                        values: series.map((item, index) => ({
                          key: item.key,
                          value: index + 1,
                        })),
                      })),
                    },
                  ],
                },
                output: { error: true, message: "too_many_chart_series" },
              },
            ],
          },
        ]}
      />
    );

    expect(screen.getByTestId("teller-agent-chart-card")).toBeInTheDocument();
    expect(
      screen.getByText("Composição mensal por categoria")
    ).toBeInTheDocument();
    expect(
      screen.queryByText("tool-build_chart output-available")
    ).not.toBeInTheDocument();
  });

  it("renders generic tool errors in full mode", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="full"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-get_user_data",
                state: "output-error",
                errorText: "Falha redigida",
              },
            ],
          },
        ]}
      />
    );

    expect(
      screen.getByText("Consultar dados output-error")
    ).toBeInTheDocument();
    expect(screen.getByText("Falha redigida")).toBeInTheDocument();
  });

  it("renders legacy tool-invocation error states as tool errors", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="full"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-get_user_data",
                state: "error",
                errorText: "Falha redigida",
              },
            ],
          },
        ]}
      />
    );

    expect(
      screen.getByText("Consultar dados output-error")
    ).toBeInTheDocument();
    expect(screen.getByText("Falha redigida")).toBeInTheDocument();
  });

  it("renders completed parts with error text as tool errors", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="full"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-get_user_data",
                state: "output-available",
                errorText: "Falha redigida",
              },
            ],
          },
        ]}
      />
    );

    expect(
      screen.getByText("Consultar dados output-error")
    ).toBeInTheDocument();
    expect(screen.getByText("Falha redigida")).toBeInTheDocument();
  });

  it("renders persisted validation-error outputs as tool errors", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="full"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                output: { error: true, message: "periods: Required" },
              },
            ],
          },
        ]}
      />
    );

    expect(screen.getByText("Gerar gráfico output-error")).toBeInTheDocument();
    expect(screen.getByText(/periods: Required/)).toBeInTheDocument();
  });

  it("renders string failure outputs as tool errors", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="full"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-get_user_data",
                state: "output-available",
                output: "Nao consegui executar a consulta no banco agora.",
              },
            ],
          },
        ]}
      />
    );

    expect(
      screen.getByText("Consultar dados output-error")
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Nao consegui executar a consulta/)
    ).toBeInTheDocument();
  });

  it("renders safe failure outputs as tool errors", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="full"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-firecrawl_search",
                state: "output-available",
                output: {
                  ok: false,
                  failure: { message: "Não consegui consultar a web." },
                },
              },
            ],
          },
        ]}
      />
    );

    expect(screen.getByText("Buscar na web output-error")).toBeInTheDocument();
    expect(
      screen.getByText(/Não consegui consultar a web\./)
    ).toBeInTheDocument();
  });

  it("falls back to generic tool rendering for invalid completed chart payloads", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                output: { title: "sem campos obrigatórios" },
              },
            ],
          },
        ]}
      />
    );

    expect(
      screen.getByText("Gerar gráfico output-available")
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("teller-agent-chart-card")
    ).not.toBeInTheDocument();
  });

  it("falls back to generic tool rendering for pending chart tools", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-build_chart",
                state: "input-streaming",
                input: { title: "Gastos" },
              },
            ],
          },
        ]}
      />
    );

    expect(
      screen.getByText("Gerar gráfico input-streaming")
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("teller-agent-chart-card")
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(JSON.stringify({ title: "Gastos" }))
    ).not.toBeInTheDocument();
  });

  it("shows running tool cards in transient user mode", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-get_user_data",
                state: "input-streaming",
              },
            ],
          },
        ]}
      />
    );

    expect(
      screen.getByText("Consultar dados input-streaming")
    ).toBeInTheDocument();
  });

  it("does not treat persisted messages as active transient progress after a generation settles", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        status="ready"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              { type: "tool-get_user_data", state: "output-available" },
              { type: "text", text: "Resposta já salva." },
            ],
          },
        ]}
      />
    );

    expect(screen.getByText("Resposta já salva.")).toBeInTheDocument();
  });

  it("removes completed generic tools after the transient delay and stagger", () => {
    jest.useFakeTimers();

    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-get_user_data",
                state: "output-available",
              },
            ],
          },
        ]}
      />
    );

    expect(
      screen.getByText("Consultar dados output-available")
    ).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(499);
    });

    expect(
      screen.getByText("Consultar dados output-available")
    ).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(1);
    });

    expect(
      screen.queryByText("Consultar dados output-available")
    ).not.toBeInTheDocument();

    jest.useRealTimers();
  });

  it("keeps semantic error outputs visible instead of completed-removal", () => {
    jest.useFakeTimers();

    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              {
                type: "tool-get_user_data",
                state: "output-available",
                output: { ok: false, message: "Consulta indisponível." },
              },
            ],
          },
        ]}
      />
    );

    expect(
      screen.getByText("Consultar dados output-error")
    ).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(500);
    });

    expect(
      screen.getByText("Consultar dados output-error")
    ).toBeInTheDocument();

    jest.useRealTimers();
  });

  it("keeps tool-only historical turns visible despite later assistant text", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        status="ready"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "u1",
            role: "user",
            parts: [{ type: "text", text: "Consulte meus dados" }],
          },
          {
            id: "a1",
            role: "assistant",
            parts: [{ type: "tool-get_user_data", state: "output-available" }],
          },
          {
            id: "u2",
            role: "user",
            parts: [{ type: "text", text: "Agora resuma" }],
          },
          {
            id: "a2",
            role: "assistant",
            parts: [{ type: "text", text: "Resposta posterior." }],
          },
        ]}
      />
    );

    expect(
      screen.getByText("Consultar dados output-available")
    ).toBeInTheDocument();
    expect(screen.getByText("Resposta posterior.")).toBeInTheDocument();
  });

  it("keeps multiple completed tools visible until the last tool completes", () => {
    jest.useFakeTimers();

    const messages = [
      {
        id: "m1",
        role: "assistant" as const,
        parts: [
          { type: "tool-get_user_data", state: "output-available" },
          { type: "tool-firecrawl_search", state: "input-available" },
        ],
      },
    ];

    const { rerender } = render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        generationRunId={1}
        messageStartIndex={0}
        messages={messages}
      />
    );

    act(() => {
      jest.advanceTimersByTime(1000);
    });

    expect(
      screen.getByText("Consultar dados output-available")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Buscar na web input-available")
    ).toBeInTheDocument();

    rerender(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              { type: "tool-get_user_data", state: "output-available" },
              { type: "tool-firecrawl_search", state: "output-available" },
            ],
          },
        ]}
      />
    );

    act(() => {
      jest.advanceTimersByTime(500);
    });

    expect(
      screen.queryByText("Consultar dados output-available")
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Buscar na web output-available")
    ).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(80);
    });

    expect(
      screen.queryByText("Buscar na web output-available")
    ).not.toBeInTheDocument();

    jest.useRealTimers();
  });

  it("hides only assistant text after transient completed tools until removal", () => {
    jest.useFakeTimers();

    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              { type: "text", text: "Vou montar um gráfico." },
              { type: "tool-get_user_data", state: "output-available" },
              { type: "text", text: "Resposta final." },
            ],
          },
        ]}
      />
    );

    expect(screen.getByText("Vou montar um gráfico.")).toBeInTheDocument();
    expect(screen.queryByText("Resposta final.")).not.toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(500);
    });

    expect(screen.getByText("Vou montar um gráfico.")).toBeInTheDocument();
    expect(screen.getByText("Resposta final.")).toBeInTheDocument();

    jest.useRealTimers();
  });

  it("does not restart completed-tool removal when only streaming text changes", () => {
    jest.useFakeTimers();

    const { rerender } = render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              { type: "tool-get_user_data", state: "output-available" },
              { type: "text", text: "Resposta" },
            ],
          },
        ]}
      />
    );

    act(() => {
      jest.advanceTimersByTime(250);
    });

    rerender(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              { type: "tool-get_user_data", state: "output-available" },
              { type: "text", text: "Resposta final." },
            ],
          },
        ]}
      />
    );

    act(() => {
      jest.advanceTimersByTime(250);
    });

    expect(
      screen.queryByText("Consultar dados output-available")
    ).not.toBeInTheDocument();
    expect(screen.getByText("Resposta final.")).toBeInTheDocument();

    jest.useRealTimers();
  });

  it("removes error tool cards after the transient delay when later assistant text appears", () => {
    jest.useFakeTimers();

    const { rerender } = render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [{ type: "tool-get_user_data", state: "output-error" }],
          },
        ]}
      />
    );

    expect(
      screen.getByText("Consultar dados output-error")
    ).toBeInTheDocument();

    rerender(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              { type: "tool-get_user_data", state: "output-error" },
              { type: "text", text: "Não consegui consultar os dados." },
            ],
          },
        ]}
      />
    );

    expect(
      screen.getByText("Consultar dados output-error")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Não consegui consultar os dados.")
    ).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(499);
    });

    expect(
      screen.getByText("Consultar dados output-error")
    ).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(1);
    });

    expect(
      screen.queryByText("Consultar dados output-error")
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Não consegui consultar os dados.")
    ).toBeInTheDocument();

    rerender(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        status="ready"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              { type: "tool-get_user_data", state: "output-error" },
              { type: "text", text: "Não consegui consultar os dados." },
            ],
          },
        ]}
      />
    );

    expect(
      screen.queryByText("Consultar dados output-error")
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Não consegui consultar os dados.")
    ).toBeInTheDocument();

    jest.useRealTimers();
  });

  it("hides error tool cards when terminal status arrives with later assistant text", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        status="ready"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              { type: "tool-get_user_data", state: "output-error" },
              { type: "text", text: "Não consegui consultar os dados." },
            ],
          },
        ]}
      />
    );

    expect(
      screen.queryByText("Consultar dados output-error")
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Não consegui consultar os dados.")
    ).toBeInTheDocument();
  });

  it("removes error tool cards after the transient delay when a later tool starts", () => {
    jest.useFakeTimers();

    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              { type: "tool-get_user_data", state: "output-error" },
              { type: "tool-get_user_data", state: "input-available" },
            ],
          },
        ]}
      />
    );

    expect(
      screen.getByText("Consultar dados output-error")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Consultar dados input-available")
    ).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(500);
    });

    expect(
      screen.queryByText("Consultar dados output-error")
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Consultar dados input-available")
    ).toBeInTheDocument();

    jest.useRealTimers();
  });

  it("cancels pending error-card removal when the error is no longer removable", () => {
    jest.useFakeTimers();

    const { rerender } = render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [
              { type: "tool-get_user_data", state: "output-error" },
              { type: "tool-get_user_data", state: "input-available" },
            ],
          },
        ]}
      />
    );

    expect(
      screen.getByText("Consultar dados output-error")
    ).toBeInTheDocument();

    rerender(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "m1",
            role: "assistant",
            parts: [{ type: "tool-get_user_data", state: "output-error" }],
          },
        ]}
      />
    );

    act(() => {
      jest.advanceTimersByTime(500);
    });

    expect(
      screen.getByText("Consultar dados output-error")
    ).toBeInTheDocument();

    jest.useRealTimers();
  });

  it("reserves the pending assistant slot before the SDK inserts its empty message", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        status="streaming"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "u1",
            role: "user",
            parts: [{ type: "text", text: "Analise meus dados" }],
          },
        ]}
      />
    );

    const transcript = screen.getByTestId("conversation-messages");
    const pendingSlot = screen.getByTestId("pending-assistant-slot");

    expect(pendingSlot).toBeInTheDocument();
    expect(transcript.lastElementChild).toBe(pendingSlot);
  });

  it("does not duplicate the pending assistant slot after the empty assistant message exists", () => {
    render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        status="streaming"
        generationRunId={1}
        messageStartIndex={0}
        messages={[
          {
            id: "u1",
            role: "user",
            parts: [{ type: "text", text: "Analise meus dados" }],
          },
          {
            id: "a1",
            role: "assistant",
            parts: [],
          },
        ]}
      />
    );

    const transcript = screen.getByTestId("conversation-messages");

    expect(
      screen.queryByTestId("pending-assistant-slot")
    ).not.toBeInTheDocument();
    expect(transcript.children).toHaveLength(2);
  });

  it("replaces completed chart tool cards with chart artifacts immediately in transient mode", () => {
    jest.useFakeTimers();

    const messages = [
      {
        id: "m1",
        role: "assistant" as const,
        parts: [
          {
            type: "tool-build_chart",
            state: "output-available",
            output: chartOutput,
          },
        ],
      },
    ];

    const { rerender } = render(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        generationRunId={1}
        messageStartIndex={0}
        messages={messages}
      />
    );

    expect(
      screen.queryByText("Gerar gráfico output-available")
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("teller-agent-chart-card")).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(500);
    });

    expect(screen.getByTestId("teller-agent-chart-card")).toBeInTheDocument();

    rerender(
      <TellerAgentTranscript
        toolDebugMode="summary"
        toolDisplayMode="transient_user_sequence"
        status="ready"
        generationRunId={1}
        messageStartIndex={0}
        messages={messages}
      />
    );

    expect(
      screen.queryByText("Gerar gráfico output-available")
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("teller-agent-chart-card")).toBeInTheDocument();

    jest.useRealTimers();
  });
});
