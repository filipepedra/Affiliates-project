import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  TellerAgentChartCard,
  parseTellerAgentChartPayload,
} from "./teller-agent-chart-card";
import type { TellerAgentChartPayload } from "@/lib/teller-agent/chart-payload";

jest.mock("@/components/ui/checkbox", () => ({
  Checkbox: ({
    checked,
    onCheckedChange,
    "aria-label": ariaLabel,
  }: {
    checked?: boolean;
    onCheckedChange?: () => void;
    "aria-label"?: string;
  }) => (
    <input
      aria-label={ariaLabel}
      checked={checked}
      onChange={onCheckedChange}
      type="checkbox"
    />
  ),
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
      fill,
    }: {
      children?: ReactNode;
      data?: unknown[];
      dataKey?: string;
      layout?: string;
      stackId?: string;
      type?: string;
      fill?: string;
    }) {
      return (
        <div
          data-testid={dataKey ? `${testId}-${dataKey}` : testId}
          data-axis-type={type}
          data-chart-data={data ? JSON.stringify(data) : undefined}
          data-fill={fill}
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
    Area: createElement("chart-area"),
    AreaChart: createElement("chart-primitive-area"),
    Bar: createElement("chart-series"),
    BarChart: createElement("chart-primitive-bar"),
    CartesianGrid: createElement("chart-grid"),
    Cell: createElement("chart-cell"),
    Line: createElement("chart-series"),
    LineChart: createElement("chart-primitive-line"),
    Pie: createElement("chart-pie"),
    PieChart: createElement("chart-primitive-pie"),
    PolarAngleAxis: createElement("chart-polar-angle-axis"),
    RadialBar: createElement("chart-radial-bar"),
    RadialBarChart: createElement("chart-primitive-radial"),
    ResponsiveContainer: ({ children }: { children: ReactNode }) => (
      <div data-testid="chart-responsive-container">{children}</div>
    ),
    Tooltip: createElement("chart-tooltip"),
    XAxis: createElement("chart-x-axis"),
    YAxis: createElement("chart-y-axis"),
  };
});

const areaPayload: TellerAgentChartPayload = {
  type: "area",
  title: "Evolução com volume",
  xAxisLabel: "Mês",
  valueFormat: "currency",
  series: [{ key: "expenses", label: "Gastos" }],
  defaultPeriodKey: "quarter",
  periods: [
    {
      key: "quarter",
      label: "Trimestre",
      data: [
        { x: "Jan", values: [{ key: "expenses", value: 100 }] },
        { x: "Fev", values: [{ key: "expenses", value: 120 }] },
        { x: "Mar", values: [{ key: "expenses", value: 90 }] },
      ],
    },
  ],
};

const sixMonthAreaPayload: TellerAgentChartPayload = {
  ...areaPayload,
  defaultPeriodKey: "last_6_months",
  periods: [
    {
      key: "last_6_months",
      label: "6 meses",
      data: [
        { x: "Jan", values: [{ key: "expenses", value: 100 }] },
        { x: "Fev", values: [{ key: "expenses", value: 120 }] },
        { x: "Mar", values: [{ key: "expenses", value: 90 }] },
        { x: "Abr", values: [{ key: "expenses", value: 130 }] },
        { x: "Mai", values: [{ key: "expenses", value: 110 }] },
        { x: "Jun", values: [{ key: "expenses", value: 140 }] },
      ],
    },
  ],
};

const stackedAreaPayload: TellerAgentChartPayload = {
  ...areaPayload,
  type: "stackedArea",
  title: "Composição no tempo",
  series: [
    { key: "fixed", label: "Fixos" },
    { key: "variable", label: "Variáveis" },
  ],
  periods: [
    {
      key: "quarter",
      label: "Trimestre",
      data: [
        {
          x: "Jan",
          values: [
            { key: "fixed", value: 100 },
            { key: "variable", value: 50 },
          ],
        },
        {
          x: "Fev",
          values: [
            { key: "fixed", value: 110 },
            { key: "variable", value: 60 },
          ],
        },
        {
          x: "Mar",
          values: [
            { key: "fixed", value: 90 },
            { key: "variable", value: 70 },
          ],
        },
      ],
    },
  ],
};

const donutPayload: TellerAgentChartPayload = {
  type: "donut",
  title: "Composição por categoria",
  valueFormat: "currency",
  defaultPeriodKey: "current_month",
  centerMetric: "total",
  periods: [
    {
      key: "current_month",
      label: "Atual",
      slices: [
        { key: "food", label: "Mercado", value: 500 },
        { key: "transport", label: "Transporte", value: 200 },
      ],
    },
    {
      key: "previous_month",
      label: "Anterior",
      slices: [
        { key: "food", label: "Mercado", value: 300 },
        { key: "transport", label: "Transporte", value: 100 },
      ],
    },
  ],
};

const radialPayload: TellerAgentChartPayload = {
  type: "radial",
  title: "Uso do orçamento",
  label: "Orçamento",
  valueFormat: "currency",
  defaultPeriodKey: "current_month",
  periods: [
    { key: "current_month", label: "Atual", value: 1180, maxValue: 1000 },
    { key: "previous_month", label: "Anterior", value: 500, maxValue: 1000 },
  ],
};

describe("TellerAgentChartCard", () => {
  it("renders area payloads with AreaChart", () => {
    render(<TellerAgentChartCard payload={areaPayload} />);

    expect(screen.getByText("Evolução com volume")).toBeInTheDocument();
    expect(screen.getByTestId("chart-primitive-area")).toHaveAttribute(
      "data-chart-data",
      expect.stringContaining("expenses")
    );
    expect(screen.getByTestId("chart-area-expenses")).toBeInTheDocument();
  });

  it("renders stackedArea series with stackId", () => {
    render(<TellerAgentChartCard payload={stackedAreaPayload} />);

    expect(screen.getByTestId("chart-area-fixed")).toHaveAttribute(
      "data-stack-id",
      "total"
    );
    expect(screen.getByTestId("chart-area-variable")).toHaveAttribute(
      "data-stack-id",
      "total"
    );
  });

  it("does not render front-generated period chips for single-period monthly cartesian charts", () => {
    render(<TellerAgentChartCard payload={sixMonthAreaPayload} />);

    expect(screen.queryByText("3 meses")).not.toBeInTheDocument();
    expect(screen.queryByText("6 meses")).not.toBeInTheDocument();
  });

  it("does not render front-generated period chips for long single-period monthly cartesian charts", () => {
    render(
      <TellerAgentChartCard
        payload={{
          ...areaPayload,
          defaultPeriodKey: "last_13_months",
          periods: [
            {
              key: "last_13_months",
              label: "13 meses",
              data: Array.from({ length: 13 }, (_, index) => ({
                x: `M${index + 1}`,
                values: [{ key: "expenses", value: 100 + index }],
              })),
            },
          ],
        }}
      />
    );

    expect(screen.queryByText("3 meses")).not.toBeInTheDocument();
    expect(screen.queryByText("6 meses")).not.toBeInTheDocument();
    expect(screen.queryByText("12 meses")).not.toBeInTheDocument();
    expect(screen.queryByText("Tudo")).not.toBeInTheDocument();
    expect(screen.getByTestId("chart-primitive-area")).toHaveAttribute(
      "data-chart-data",
      expect.stringContaining('"M1"')
    );
  });

  it("renders only AI-provided period chips for multi-period cartesian charts", () => {
    render(
      <TellerAgentChartCard
        payload={{
          ...areaPayload,
          defaultPeriodKey: "last_3_months",
          periods: [
            {
              key: "last_3_months",
              label: "3 meses",
              data: [
                { x: "Abr", values: [{ key: "expenses", value: 130 }] },
                { x: "Mai", values: [{ key: "expenses", value: 110 }] },
                { x: "Jun", values: [{ key: "expenses", value: 140 }] },
              ],
            },
            sixMonthAreaPayload.periods[0],
          ],
        }}
      />
    );

    expect(screen.getByText("3 meses")).toBeInTheDocument();
    expect(screen.getByText("6 meses")).toBeInTheDocument();
    expect(screen.queryByText("12 meses")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("6 meses"));

    expect(screen.getByTestId("chart-primitive-area")).toHaveAttribute(
      "data-chart-data",
      expect.stringContaining('"Jan"')
    );
  });

  it("does not render row-window chips for category ranking charts", () => {
    render(
      <TellerAgentChartCard
        payload={{
          ...areaPayload,
          type: "bar",
          xAxisLabel: "Categoria",
          periods: [
            {
              key: "current_month",
              label: "Mês atual",
              data: [
                { x: "Mercado", values: [{ key: "expenses", value: 100 }] },
                {
                  x: "Transporte",
                  values: [{ key: "expenses", value: 120 }],
                },
                { x: "Lazer", values: [{ key: "expenses", value: 90 }] },
                { x: "Saúde", values: [{ key: "expenses", value: 130 }] },
              ],
            },
          ],
          defaultPeriodKey: "current_month",
        }}
      />
    );

    expect(screen.queryByText("3 períodos")).not.toBeInTheDocument();
    expect(screen.queryByText("4 períodos")).not.toBeInTheDocument();
  });

  it("renders donut payloads with center totals", () => {
    render(<TellerAgentChartCard payload={donutPayload} />);

    expect(screen.getByTestId("chart-primitive-pie")).toBeInTheDocument();
    expect(screen.getByTestId("chart-pie-value")).toHaveAttribute(
      "data-chart-data",
      expect.stringContaining("food")
    );
    expect(screen.getByText("R$ 700,00")).toBeInTheDocument();
  });

  it("updates donut slice visibility and center total locally", () => {
    render(<TellerAgentChartCard payload={donutPayload} />);

    fireEvent.click(screen.getByLabelText("Alternar fatia Mercado"));

    expect(screen.getByText("R$ 200,00")).toBeInTheDocument();
    expect(screen.getByTestId("chart-pie-value")).not.toHaveAttribute(
      "data-chart-data",
      expect.stringContaining("food")
    );
  });

  it("preserves donut slice colors when earlier slices are hidden", () => {
    render(<TellerAgentChartCard payload={donutPayload} />);

    fireEvent.click(screen.getByLabelText("Alternar fatia Mercado"));

    expect(screen.getByTestId("chart-cell")).toHaveAttribute(
      "data-fill",
      "hsl(var(--chart-2))"
    );
  });

  it("resets donut slice visibility when switching periods", () => {
    render(
      <TellerAgentChartCard
        payload={{
          ...donutPayload,
          periods: [
            donutPayload.periods[0],
            {
              key: "previous_month",
              label: "Anterior",
              slices: [
                { key: "food", label: "Mercado anterior", value: 300 },
                { key: "rent", label: "Aluguel", value: 100 },
              ],
            },
          ],
        }}
      />
    );

    fireEvent.click(screen.getByLabelText("Alternar fatia Mercado"));
    fireEvent.click(screen.getByText("Anterior"));

    expect(screen.getByText("R$ 400,00")).toBeInTheDocument();
    expect(screen.getByTestId("chart-pie-value")).toHaveAttribute(
      "data-chart-data",
      expect.stringContaining("rent")
    );
  });

  it("hides the donut center metric when every visible slice is toggled off", () => {
    render(<TellerAgentChartCard payload={donutPayload} />);

    fireEvent.click(screen.getByLabelText("Alternar fatia Mercado"));
    fireEvent.click(screen.getByLabelText("Alternar fatia Transporte"));

    expect(screen.queryByText("R$ 0,00")).not.toBeInTheDocument();
    expect(screen.queryByText("total")).not.toBeInTheDocument();
  });

  it("supports donut largestSlice and none center metrics", () => {
    const { rerender } = render(
      <TellerAgentChartCard
        payload={{ ...donutPayload, centerMetric: "largestSlice" }}
      />
    );

    expect(screen.getByText("R$ 500,00")).toBeInTheDocument();
    expect(screen.getByText("maior fatia")).toBeInTheDocument();

    rerender(
      <TellerAgentChartCard
        payload={{ ...donutPayload, centerMetric: "none" }}
      />
    );

    expect(screen.queryByText("R$ 700,00")).not.toBeInTheDocument();
  });

  it("renders radial overflow with capped visual value and real center percentage", () => {
    render(<TellerAgentChartCard payload={radialPayload} />);

    expect(screen.getByText("118%")).toBeInTheDocument();
    expect(screen.getByText("R$ 1.180,00 de R$ 1.000,00")).toBeInTheDocument();

    const chartData = JSON.parse(
      screen
        .getByTestId("chart-primitive-radial")
        .getAttribute("data-chart-data") ?? "[]"
    ) as Array<{ visualValue?: number }>;

    expect(chartData[0]?.visualValue).toBe(100);
  });

  it("toggles cartesian series visibility from the legend", () => {
    render(<TellerAgentChartCard payload={stackedAreaPayload} />);

    fireEvent.click(screen.getByLabelText("Alternar serie Fixos"));

    expect(screen.queryByTestId("chart-area-fixed")).not.toBeInTheDocument();
    expect(screen.getByTestId("chart-area-variable")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Alternar serie Fixos"));

    expect(screen.getByTestId("chart-area-fixed")).toBeInTheDocument();
  });

  it("switches radial periods locally", () => {
    render(<TellerAgentChartCard payload={radialPayload} />);

    fireEvent.click(screen.getByText("Anterior"));

    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.getByText("R$ 500,00 de R$ 1.000,00")).toBeInTheDocument();
  });

  it("returns null for invalid legacy dynamic-row payloads", () => {
    expect(
      parseTellerAgentChartPayload({
        type: "line",
        title: "Legado",
        xAxisKey: "month",
        valueFormat: "currency",
        series: [{ key: "expenses", label: "Gastos" }],
        defaultPeriodKey: "last_3_months",
        periods: [
          {
            key: "last_3_months",
            label: "3 meses",
            data: [{ month: "Jan", expenses: 1200 }],
          },
        ],
      })
    ).toBeNull();
  });
});
