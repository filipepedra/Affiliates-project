"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  XAxis,
  YAxis,
} from "recharts";
import { useMemo, useState } from "react";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Checkbox } from "@/components/ui/checkbox";
import {
  tellerAgentChartPayloadSchema,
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
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
      maximumFractionDigits: 2,
    }).format(value);
  }

  if (format === "percent") {
    return new Intl.NumberFormat("pt-BR", {
      style: "percent",
      maximumFractionDigits: 1,
    }).format(value);
  }

  return new Intl.NumberFormat("pt-BR", {
    maximumFractionDigits: 2,
  }).format(value);
}

function formatCompactNumber(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    maximumFractionDigits: 1,
  }).format(value);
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

  if (format === "currency") {
    const absoluteValue = Math.abs(value);

    if (absoluteValue >= 1_000_000) {
      return `${formatCompactNumber(value / 1_000_000)} mi`;
    }

    if (absoluteValue >= 1_000) {
      return `${formatCompactNumber(value / 1_000)} mil`;
    }

    return formatCompactNumber(value);
  }

  if (format === "percent") {
    return new Intl.NumberFormat("pt-BR", {
      style: "percent",
      maximumFractionDigits: 1,
    }).format(value);
  }

  const absoluteValue = Math.abs(value);

  if (absoluteValue >= 1_000_000) {
    return `${formatCompactNumber(value / 1_000_000)} mi`;
  }

  if (absoluteValue >= 1_000) {
    return `${formatCompactNumber(value / 1_000)} mil`;
  }

  return formatCompactNumber(value);
}

export function parseTellerAgentChartPayload(
  output: unknown
): TellerAgentChartPayload | null {
  const parsed = tellerAgentChartPayloadSchema.safeParse(output);

  return parsed.success ? parsed.data : null;
}

export function TellerAgentChartCard({
  payload,
  className,
}: TellerAgentChartCardProps) {
  const [selectedPeriodKey, setSelectedPeriodKey] = useState(
    payload.defaultPeriodKey
  );
  const [visibleSeriesKeys, setVisibleSeriesKeys] = useState(
    () => new Set(payload.series.map(series => series.key))
  );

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
            color:
              series.color ??
              DEFAULT_CHART_COLORS[index % DEFAULT_CHART_COLORS.length],
          },
        ])
      ),
    [payload.series]
  );

  const visibleSeries = payload.series.filter(series =>
    visibleSeriesKeys.has(series.key)
  );
  const ChartPrimitive = payload.type === "line" ? LineChart : BarChart;
  const isHorizontalBar =
    payload.type !== "line" && payload.orientation === "horizontal";
  const chartMinHeight = isHorizontalBar
    ? Math.max(256, selectedPeriod.data.length * 40)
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
    <div
      className={cn(
        "my-3 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm",
        className
      )}
      data-testid="teller-agent-chart-card"
    >
      <div className="border-b border-slate-100 px-4 py-3">
        <h3 className="text-sm font-semibold text-slate-950">
          {payload.title}
        </h3>
      </div>

      <div className="space-y-4 p-4">
        {payload.periods.length > 1 ? (
          <div
            aria-label="Selecionar periodo do grafico"
            className="inline-flex rounded-lg bg-slate-100 p-1"
            role="group"
          >
            {payload.periods.map(period => (
              <button
                key={period.key}
                type="button"
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors",
                  selectedPeriod.key === period.key
                    ? "bg-white text-slate-950 shadow-sm"
                    : "hover:text-slate-950"
                )}
                onClick={() => setSelectedPeriodKey(period.key)}
              >
                {period.label}
              </button>
            ))}
          </div>
        ) : null}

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
            data={selectedPeriod.data}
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
                  dataKey={payload.xAxisKey}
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
                  dataKey={payload.xAxisKey}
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
                className="flex items-center gap-2 text-xs font-medium text-slate-600"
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
                    background:
                      series.color ??
                      DEFAULT_CHART_COLORS[index % DEFAULT_CHART_COLORS.length],
                  }}
                />
                {series.label}
              </label>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
