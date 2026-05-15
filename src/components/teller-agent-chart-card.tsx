"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
  XAxis,
  YAxis,
} from "recharts";
import { useEffect, useMemo, useState } from "react";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Checkbox } from "@/components/ui/checkbox";
import {
  TELLER_AGENT_CHART_INTERNAL_X_KEY,
  tellerAgentChartPayloadSchema,
  type CartesianChartPayload,
  type DonutChartPayload,
  type RadialChartPayload,
  type TellerAgentChartPayload,
} from "@/lib/teller-agent/chart-payload";
import { cn } from "@/lib/utils";

const DEFAULT_CHART_COLORS = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-3))",
  "hsl(var(--chart-4))",
  "hsl(var(--chart-5))",
];
const HORIZONTAL_BAR_MAX_HEIGHT = 640;
const CARTESIAN_ROW_WINDOW_COUNTS = [3, 6, 12] as const;

const CURRENCY_BRL_FORMATTER = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 2,
});
const PERCENT_BR_FORMATTER = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  maximumFractionDigits: 1,
});
const WHOLE_PERCENT_BR_FORMATTER = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  maximumFractionDigits: 0,
});
const DECIMAL_BR_FORMATTER = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 2,
});
const COMPACT_BR_FORMATTER = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 1,
});

type TellerAgentChartCardProps = {
  payload: TellerAgentChartPayload;
  className?: string;
};

function formatChartValue(
  value: unknown,
  format: TellerAgentChartPayload["valueFormat"]
) {
  if (typeof value !== "number") {
    return String(value ?? "");
  }

  if (format === "currency") {
    return CURRENCY_BRL_FORMATTER.format(value);
  }

  if (format === "percent") {
    return PERCENT_BR_FORMATTER.format(value);
  }

  return DECIMAL_BR_FORMATTER.format(value);
}

function formatCompactNumber(value: number) {
  return COMPACT_BR_FORMATTER.format(value);
}

function compactifyAxisValue(value: number) {
  const absoluteValue = Math.abs(value);

  if (absoluteValue >= 1_000_000) {
    return `${formatCompactNumber(value / 1_000_000)} mi`;
  }

  if (absoluteValue >= 1_000) {
    return `${formatCompactNumber(value / 1_000)} mil`;
  }

  return formatCompactNumber(value);
}

function formatAxisValue(
  value: unknown,
  format: TellerAgentChartPayload["valueFormat"]
) {
  if (typeof value !== "number") {
    return String(value ?? "");
  }

  if (value === 0) {
    return "0";
  }

  if (format === "percent") {
    return PERCENT_BR_FORMATTER.format(value);
  }

  return compactifyAxisValue(value);
}

function getDefaultColor(index: number) {
  return DEFAULT_CHART_COLORS[index % DEFAULT_CHART_COLORS.length];
}

function normalizeLabelForMatching(label: string) {
  return label
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function isTimeLikeAxisLabel(label: string) {
  const normalizedLabel = normalizeLabelForMatching(label);

  return /\b(mes|periodo|data|dia|semana|trimestre|ano)s?\b/.test(
    normalizedLabel
  );
}

function getRowWindowUnitLabel(axisLabel: string) {
  const normalizedLabel = normalizeLabelForMatching(axisLabel);

  if (/\bmes(es)?\b/.test(normalizedLabel)) {
    return "meses";
  }

  if (/\bdia(s)?\b|\bdata(s)?\b/.test(normalizedLabel)) {
    return "dias";
  }

  if (/\bsemana(s)?\b/.test(normalizedLabel)) {
    return "semanas";
  }

  if (/\btrimestre(s)?\b/.test(normalizedLabel)) {
    return "trimestres";
  }

  if (/\bano(s)?\b/.test(normalizedLabel)) {
    return "anos";
  }

  return "períodos";
}

type RowWindowPeriodOption = {
  key: string;
  label: string;
  rowCount: number;
};

function getCartesianRowWindowPeriodOptions({
  hasSinglePeriod,
  rowCount,
  xAxisLabel,
}: {
  hasSinglePeriod: boolean;
  rowCount: number;
  xAxisLabel: string;
}): RowWindowPeriodOption[] {
  if (!hasSinglePeriod || rowCount <= 3 || !isTimeLikeAxisLabel(xAxisLabel)) {
    return [];
  }

  const counts = CARTESIAN_ROW_WINDOW_COUNTS.filter(
    count => count < rowCount
  );
  const optionCounts = [...counts, rowCount];
  const unitLabel = getRowWindowUnitLabel(xAxisLabel);

  return optionCounts.map(count => ({
    key: `last_${count}_rows`,
    label:
      count === rowCount && count > CARTESIAN_ROW_WINDOW_COUNTS.at(-1)!
        ? "Tudo"
        : `${count} ${unitLabel}`,
    rowCount: count,
  }));
}

export function parseTellerAgentChartPayload(
  output: unknown
): TellerAgentChartPayload | null {
  const parsed = tellerAgentChartPayloadSchema.safeParse(output);

  return parsed.success ? parsed.data : null;
}

function PeriodSelector({
  periods,
  selectedPeriodKey,
  onSelectPeriod,
}: {
  periods: Array<{ key: string; label: string }>;
  selectedPeriodKey: string;
  onSelectPeriod: (periodKey: string) => void;
}) {
  if (periods.length <= 1) {
    return null;
  }

  return (
    <div
      aria-label="Selecionar periodo do grafico"
      className="inline-flex rounded-lg bg-muted p-1"
      role="group"
    >
      {periods.map(period => (
        <button
          key={period.key}
          type="button"
          className={cn(
            "rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors",
            selectedPeriodKey === period.key
              ? "bg-background text-foreground shadow-sm"
              : "hover:text-foreground"
          )}
          onClick={() => onSelectPeriod(period.key)}
        >
          {period.label}
        </button>
      ))}
    </div>
  );
}

function CartesianChart({ payload }: { payload: CartesianChartPayload }) {
  const [selectedPeriodKey, setSelectedPeriodKey] = useState(
    payload.defaultPeriodKey
  );
  const [visibleSeriesKeys, setVisibleSeriesKeys] = useState(
    () => new Set(payload.series.map(series => series.key))
  );

  useEffect(() => {
    setSelectedPeriodKey(current =>
      payload.periods.some(period => period.key === current)
        ? current
        : payload.defaultPeriodKey
    );
    setVisibleSeriesKeys(new Set(payload.series.map(series => series.key)));
  }, [payload.defaultPeriodKey, payload.periods, payload.series]);

  const selectedPeriod =
    payload.periods.find(period => period.key === selectedPeriodKey) ??
    payload.periods.find(period => period.key === payload.defaultPeriodKey) ??
    payload.periods[0];
  const chartConfig = useMemo<ChartConfig>(
    () =>
      Object.fromEntries(
        payload.series.map((series, index) => [
          series.key,
          {
            label: series.label,
            color: series.color ?? getDefaultColor(index),
          },
        ])
      ),
    [payload.series]
  );
  const rowWindowPeriodOptions = useMemo(
    () =>
      getCartesianRowWindowPeriodOptions({
        hasSinglePeriod: payload.periods.length === 1,
        rowCount: selectedPeriod.data.length,
        xAxisLabel: payload.xAxisLabel,
      }),
    [payload.periods.length, payload.xAxisLabel, selectedPeriod.data.length]
  );
  const defaultRowWindowPeriodKey = rowWindowPeriodOptions.at(-1)?.key ?? null;
  const [selectedRowWindowPeriodKey, setSelectedRowWindowPeriodKey] = useState<
    string | null
  >(defaultRowWindowPeriodKey);

  useEffect(() => {
    setSelectedRowWindowPeriodKey(current =>
      current && rowWindowPeriodOptions.some(option => option.key === current)
        ? current
        : (rowWindowPeriodOptions.at(-1)?.key ?? null)
    );
  }, [rowWindowPeriodOptions]);

  const selectedRowWindowPeriod =
    rowWindowPeriodOptions.find(
      option => option.key === selectedRowWindowPeriodKey
    ) ?? rowWindowPeriodOptions.at(-1);
  const chartRows = selectedRowWindowPeriod
    ? selectedPeriod.data.slice(-selectedRowWindowPeriod.rowCount)
    : selectedPeriod.data;
  const chartData = useMemo(
    () =>
      chartRows.map(row => ({
        [TELLER_AGENT_CHART_INTERNAL_X_KEY]: row.x,
        ...Object.fromEntries(
          row.values.map(value => [value.key, value.value] as const)
        ),
      })),
    [chartRows]
  );
  const visibleSeries = payload.series.filter(series =>
    visibleSeriesKeys.has(series.key)
  );
  const isAreaChart = payload.type === "area" || payload.type === "stackedArea";
  const ChartPrimitive = isAreaChart
    ? AreaChart
    : payload.type === "line"
      ? LineChart
      : BarChart;
  const isHorizontalBar =
    (payload.type === "bar" || payload.type === "stackedBar") &&
    payload.orientation === "horizontal";
  const chartMinHeight = isHorizontalBar
    ? Math.min(
        HORIZONTAL_BAR_MAX_HEIGHT,
        Math.max(256, chartRows.length * 40)
      )
    : undefined;

  const toggleSeries = (seriesKey: string) => {
    setVisibleSeriesKeys(current => {
      const next = new Set(current);

      if (next.has(seriesKey)) {
        next.delete(seriesKey);
      } else {
        next.add(seriesKey);
      }

      return next;
    });
  };

  return (
    <>
      {payload.periods.length > 1 ? (
        <PeriodSelector
          periods={payload.periods}
          selectedPeriodKey={selectedPeriod.key}
          onSelectPeriod={setSelectedPeriodKey}
        />
      ) : (
        <PeriodSelector
          periods={rowWindowPeriodOptions}
          selectedPeriodKey={
            selectedRowWindowPeriod?.key ?? defaultRowWindowPeriodKey ?? ""
          }
          onSelectPeriod={setSelectedRowWindowPeriodKey}
        />
      )}

      <ChartContainer
        config={chartConfig}
        className="h-[16rem] w-full aspect-auto"
        style={
          chartMinHeight === undefined
            ? undefined
            : { minHeight: chartMinHeight }
        }
      >
        <ChartPrimitive
          accessibilityLayer
          data={chartData}
          layout={isHorizontalBar ? "vertical" : undefined}
          margin={{ top: 12, right: 16, bottom: 8, left: 8 }}
        >
          <CartesianGrid
            horizontal={isHorizontalBar ? false : undefined}
            vertical={isHorizontalBar ? undefined : false}
            strokeDasharray="3 3"
          />
          {isHorizontalBar ? (
            <>
              <XAxis
                type="number"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                tickFormatter={value =>
                  formatAxisValue(value, payload.valueFormat)
                }
              />
              <YAxis
                dataKey={TELLER_AGENT_CHART_INTERNAL_X_KEY}
                type="category"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                width={96}
              />
            </>
          ) : (
            <>
              <XAxis
                dataKey={TELLER_AGENT_CHART_INTERNAL_X_KEY}
                tickLine={false}
                axisLine={false}
                tickMargin={8}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                tickFormatter={value =>
                  formatAxisValue(value, payload.valueFormat)
                }
                width={48}
              />
            </>
          )}
          <ChartTooltip
            content={
              <ChartTooltipContent
                formatter={(value, name) => (
                  <div className="flex min-w-[10rem] items-center justify-between gap-3">
                    <span className="text-muted-foreground">
                      {chartConfig[String(name)]?.label ?? String(name)}
                    </span>
                    <span className="font-mono font-medium tabular-nums text-foreground">
                      {formatChartValue(value, payload.valueFormat)}
                    </span>
                  </div>
                )}
              />
            }
          />
          {visibleSeries.map(series =>
            payload.type === "line" ? (
              <Line
                key={series.key}
                type="monotone"
                dataKey={series.key}
                stroke={`var(--color-${series.key})`}
                strokeWidth={2}
                dot={false}
              />
            ) : isAreaChart ? (
              <Area
                key={series.key}
                type="monotone"
                dataKey={series.key}
                fill={`var(--color-${series.key})`}
                stroke={`var(--color-${series.key})`}
                fillOpacity={payload.type === "stackedArea" ? 0.72 : 0.18}
                stackId={payload.type === "stackedArea" ? "total" : undefined}
              />
            ) : (
              <Bar
                key={series.key}
                dataKey={series.key}
                fill={`var(--color-${series.key})`}
                radius={payload.type === "stackedBar" ? 0 : 4}
                stackId={payload.type === "stackedBar" ? "total" : undefined}
              />
            )
          )}
        </ChartPrimitive>
      </ChartContainer>

      {payload.series.length > 1 ? (
        <div className="flex flex-wrap gap-3">
          {payload.series.map((series, index) => (
            <label
              key={series.key}
              className="flex items-center gap-2 text-xs font-medium text-muted-foreground"
            >
              <Checkbox
                aria-label={`Alternar serie ${series.label}`}
                checked={visibleSeriesKeys.has(series.key)}
                onCheckedChange={() => toggleSeries(series.key)}
              />
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-[2px]"
                style={{
                  backgroundColor: series.color ?? getDefaultColor(index),
                }}
              />
              {series.label}
            </label>
          ))}
        </div>
      ) : null}
    </>
  );
}

function DonutChart({ payload }: { payload: DonutChartPayload }) {
  const [selectedPeriodKey, setSelectedPeriodKey] = useState(
    payload.defaultPeriodKey
  );
  const selectedPeriod =
    payload.periods.find(period => period.key === selectedPeriodKey) ??
    payload.periods.find(period => period.key === payload.defaultPeriodKey) ??
    payload.periods[0];
  const [visibleSliceKeys, setVisibleSliceKeys] = useState(
    () => new Set(selectedPeriod.slices.map(slice => slice.key))
  );

  useEffect(() => {
    const nextSelectedPeriod =
      payload.periods.find(period => period.key === selectedPeriodKey) ??
      payload.periods.find(period => period.key === payload.defaultPeriodKey) ??
      payload.periods[0];

    setSelectedPeriodKey(nextSelectedPeriod.key);
    setVisibleSliceKeys(
      new Set(nextSelectedPeriod.slices.map(slice => slice.key))
    );
  }, [payload.defaultPeriodKey, payload.periods, selectedPeriodKey]);
  const visibleSlices = selectedPeriod.slices.filter(slice =>
    visibleSliceKeys.has(slice.key)
  );
  const chartConfig = useMemo<ChartConfig>(
    () =>
      Object.fromEntries(
        selectedPeriod.slices.map((slice, index) => [
          slice.key,
          { label: slice.label, color: slice.color ?? getDefaultColor(index) },
        ])
      ),
    [selectedPeriod.slices]
  );
  const centerValue =
    payload.centerMetric === "none" || visibleSlices.length === 0
      ? null
      : payload.centerMetric === "largestSlice"
        ? Math.max(...visibleSlices.map(slice => slice.value))
        : visibleSlices.reduce((total, slice) => total + slice.value, 0);

  const toggleSlice = (sliceKey: string) => {
    setVisibleSliceKeys(current => {
      const next = new Set(current);

      if (next.has(sliceKey)) {
        next.delete(sliceKey);
      } else {
        next.add(sliceKey);
      }

      return next;
    });
  };

  return (
    <>
      <PeriodSelector
        periods={payload.periods}
        selectedPeriodKey={selectedPeriod.key}
        onSelectPeriod={setSelectedPeriodKey}
      />

      <div className="relative">
        <ChartContainer
          config={chartConfig}
          className="h-[16rem] w-full aspect-auto"
        >
          <PieChart accessibilityLayer>
            <ChartTooltip
              content={
                <ChartTooltipContent
                  hideLabel
                  formatter={(value, name) => (
                    <div className="flex min-w-[10rem] items-center justify-between gap-3">
                      <span className="text-muted-foreground">
                        {chartConfig[String(name)]?.label ?? String(name)}
                      </span>
                      <span className="font-mono font-medium tabular-nums text-foreground">
                        {formatChartValue(value, payload.valueFormat)}
                      </span>
                    </div>
                  )}
                />
              }
            />
            <Pie
              data={visibleSlices}
              dataKey="value"
              nameKey="key"
              innerRadius="58%"
              outerRadius="82%"
              paddingAngle={2}
            >
              {visibleSlices.map(slice => (
                <Cell
                  key={slice.key}
                  fill={
                    chartConfig[slice.key]?.color ??
                    slice.color ??
                    getDefaultColor(0)
                  }
                />
              ))}
            </Pie>
          </PieChart>
        </ChartContainer>
        {centerValue === null ? null : (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-center">
            <div>
              <div className="text-lg font-semibold text-foreground">
                {formatChartValue(centerValue, payload.valueFormat)}
              </div>
              <div className="text-[0.65rem] uppercase tracking-wide text-muted-foreground">
                {payload.centerMetric === "largestSlice"
                  ? "maior fatia"
                  : "total"}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-3">
        {selectedPeriod.slices.map((slice, index) => (
          <label
            key={slice.key}
            className="flex items-center gap-2 text-xs font-medium text-muted-foreground"
          >
            <Checkbox
              aria-label={`Alternar fatia ${slice.label}`}
              checked={visibleSliceKeys.has(slice.key)}
              onCheckedChange={() => toggleSlice(slice.key)}
            />
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: slice.color ?? getDefaultColor(index) }}
            />
            {slice.label}
          </label>
        ))}
      </div>
    </>
  );
}

function RadialChart({ payload }: { payload: RadialChartPayload }) {
  const [selectedPeriodKey, setSelectedPeriodKey] = useState(
    payload.defaultPeriodKey
  );

  useEffect(() => {
    setSelectedPeriodKey(current =>
      payload.periods.some(period => period.key === current)
        ? current
        : payload.defaultPeriodKey
    );
  }, [payload.defaultPeriodKey, payload.periods]);

  const selectedPeriod =
    payload.periods.find(period => period.key === selectedPeriodKey) ??
    payload.periods.find(period => period.key === payload.defaultPeriodKey) ??
    payload.periods[0];
  const percentage = selectedPeriod.value / selectedPeriod.maxValue;
  const visualPercentage = Math.max(0, Math.min(1, percentage));
  const formattedPercentage = WHOLE_PERCENT_BR_FORMATTER.format(percentage);
  const chartConfig: ChartConfig = {
    value: { label: payload.label, color: payload.color ?? getDefaultColor(0) },
  };
  const chartData = [
    {
      name: payload.label,
      value: selectedPeriod.value,
      maxValue: selectedPeriod.maxValue,
      visualValue: visualPercentage * 100,
      fill: payload.color ?? getDefaultColor(0),
    },
  ];

  return (
    <>
      <PeriodSelector
        periods={payload.periods}
        selectedPeriodKey={selectedPeriod.key}
        onSelectPeriod={setSelectedPeriodKey}
      />

      <div className="relative">
        <ChartContainer
          config={chartConfig}
          className="h-[16rem] w-full aspect-auto"
        >
          <RadialBarChart
            accessibilityLayer
            data={chartData}
            innerRadius="68%"
            outerRadius="92%"
            startAngle={90}
            endAngle={-270}
          >
            <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
            <RadialBar
              dataKey="visualValue"
              background
              cornerRadius={8}
              fill="var(--color-value)"
            />
          </RadialBarChart>
        </ChartContainer>
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-center">
          <div>
            <div className="text-2xl font-semibold text-foreground">
              {formattedPercentage}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              {formatChartValue(selectedPeriod.value, payload.valueFormat)} de{" "}
              {formatChartValue(selectedPeriod.maxValue, payload.valueFormat)}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

export function TellerAgentChartCard({
  payload,
  className,
}: TellerAgentChartCardProps) {
  return (
    <div
      className={cn(
        "my-3 overflow-hidden rounded-lg border border-border bg-card shadow-sm",
        className
      )}
      data-testid="teller-agent-chart-card"
    >
      <div className="border-b border-border px-4 py-3">
        <h3 className="text-sm font-semibold text-card-foreground">
          {payload.title}
        </h3>
      </div>

      <div className="space-y-4 p-4">
        {payload.type === "donut" ? (
          <DonutChart payload={payload} />
        ) : payload.type === "radial" ? (
          <RadialChart payload={payload} />
        ) : (
          <CartesianChart payload={payload} />
        )}
      </div>
    </div>
  );
}
