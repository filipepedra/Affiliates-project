import { z } from "zod";

export const TELLER_AGENT_CHART_TYPES = ["line", "bar", "stackedBar"] as const;
export const TELLER_AGENT_CHART_ORIENTATIONS = [
  "vertical",
  "horizontal",
] as const;
export const TELLER_AGENT_CHART_VALUE_FORMATS = [
  "currency",
  "number",
  "percent",
] as const;
export const TELLER_AGENT_CHART_MAX_PERIODS = 3;

const chartRenderableValueSchema = z.union([
  z.string(),
  z.number().finite(),
  z.boolean(),
]);

const chartDataRowSchema = z.record(z.string(), chartRenderableValueSchema);

export const tellerAgentChartPayloadSchema = z
  .object({
    type: z.enum(TELLER_AGENT_CHART_TYPES),
    title: z.string().min(1),
    xAxisKey: z.string().min(1),
    valueFormat: z.enum(TELLER_AGENT_CHART_VALUE_FORMATS),
    orientation: z.enum(TELLER_AGENT_CHART_ORIENTATIONS).optional(),
    series: z
      .array(
        z.object({
          key: z.string().min(1),
          label: z.string().min(1),
          color: z.string().min(1).optional(),
        })
      )
      .min(1),
    defaultPeriodKey: z.string().min(1),
    periods: z
      .array(
        z.object({
          key: z.string().min(1),
          label: z.string().min(1),
          data: z.array(chartDataRowSchema).min(1),
        })
      )
      .min(1)
      .max(TELLER_AGENT_CHART_MAX_PERIODS),
  })
  .superRefine((payload, context) => {
    const periodKeys = new Set(payload.periods.map(period => period.key));

    if (payload.type === "line" && payload.orientation === "horizontal") {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["orientation"],
        message: "horizontal_orientation_requires_bar_chart",
      });
    }

    if (!periodKeys.has(payload.defaultPeriodKey)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["defaultPeriodKey"],
        message: "default_period_not_found",
      });
    }

    const seriesKeys = new Set<string>();

    payload.series.forEach((series, seriesIndex) => {
      if (seriesKeys.has(series.key)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["series", seriesIndex, "key"],
          message: "duplicate_series_key",
        });
      }

      seriesKeys.add(series.key);
    });

    payload.periods.forEach((period, periodIndex) => {
      period.data.forEach((row, rowIndex) => {
        if (!(payload.xAxisKey in row)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["periods", periodIndex, "data", rowIndex, payload.xAxisKey],
            message: "missing_x_axis_key",
          });
        }

        payload.series.forEach(series => {
          if (!(series.key in row)) {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["periods", periodIndex, "data", rowIndex, series.key],
              message: "missing_series_key",
            });

            return;
          }

          if (typeof row[series.key] !== "number") {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["periods", periodIndex, "data", rowIndex, series.key],
              message: "non_numeric_series_value",
            });
          }
        });
      });
    });
  });

export type TellerAgentChartPayload = z.infer<
  typeof tellerAgentChartPayloadSchema
>;
