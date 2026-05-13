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
export const TELLER_AGENT_CHART_MAX_ROWS_PER_PERIOD = 50;
export const TELLER_AGENT_CHART_MAX_SERIES = 5;
export const TELLER_AGENT_CHART_INTERNAL_X_KEY = "__x";

// The generic token pattern allows sentinel-shaped values; payload-specific
// reserved-key checks live in superRefine where a token can collide with the
// renderer's internal row key.
const SAFE_CHART_KEY_PATTERN = /^[a-zA-Z0-9_-]+$/;
const SAFE_CHART_COLOR_PATTERN =
  /^(#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|(?:rgb|hsl)a?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?(?:\s*,\s*(?:0|1|0?\.\d+|[\d.]+%))?\s*\))$/;

const chartTokenSchema = z
  .string()
  .min(1)
  .regex(SAFE_CHART_KEY_PATTERN, "invalid_chart_key");

const chartColorSchema = z
  .string()
  .min(1)
  .regex(SAFE_CHART_COLOR_PATTERN, "invalid_series_color");

const chartRenderableValueSchema = z.union([
  z.string(),
  z.number().finite(),
  z.boolean(),
]);

const chartNumericValueSchema = z
  .number({ invalid_type_error: "non_numeric_series_value" })
  .finite("non_numeric_series_value");

const chartSeriesSchema = z
  .object({
    key: chartTokenSchema,
    label: z.string().min(1),
    color: chartColorSchema.optional(),
  })
  .strict();

const chartDataValueSchema = z
  .object({
    key: chartTokenSchema,
    value: chartNumericValueSchema,
  })
  .strict();

const chartDataRowSchema = z
  .object({
    x: chartRenderableValueSchema,
    values: z.array(chartDataValueSchema).min(1),
  })
  .strict();

const chartPeriodSchema = z
  .object({
    key: z.string().min(1),
    label: z.string().min(1),
    data: z
      .array(chartDataRowSchema)
      .min(1)
      .max(TELLER_AGENT_CHART_MAX_ROWS_PER_PERIOD, "too_many_chart_rows"),
  })
  .strict();

export const tellerAgentChartPayloadSchema = z
  .object({
    type: z.enum(TELLER_AGENT_CHART_TYPES),
    title: z.string().min(1),
    xAxisLabel: z.string().min(1),
    valueFormat: z.enum(TELLER_AGENT_CHART_VALUE_FORMATS),
    orientation: z.enum(TELLER_AGENT_CHART_ORIENTATIONS).optional(),
    series: z
      .array(chartSeriesSchema)
      .min(1)
      .max(TELLER_AGENT_CHART_MAX_SERIES, "too_many_chart_series"),
    defaultPeriodKey: z.string().min(1),
    periods: z
      .array(chartPeriodSchema)
      .min(1)
      .max(TELLER_AGENT_CHART_MAX_PERIODS),
  })
  .strict()
  .superRefine((payload, context) => {
    const periodKeys = new Set<string>();

    payload.periods.forEach((period, periodIndex) => {
      if (periodKeys.has(period.key)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["periods", periodIndex, "key"],
          message: "duplicate_period_key",
        });
      }

      periodKeys.add(period.key);
    });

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
      if (series.key === TELLER_AGENT_CHART_INTERNAL_X_KEY) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["series", seriesIndex, "key"],
          message: "reserved_series_key",
        });
      }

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
        const rowValueKeys = new Set<string>();

        row.values.forEach((rowValue, valueIndex) => {
          if (rowValueKeys.has(rowValue.key)) {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              path: [
                "periods",
                periodIndex,
                "data",
                rowIndex,
                "values",
                valueIndex,
                "key",
              ],
              message: "duplicate_series_value_key",
            });
          }

          rowValueKeys.add(rowValue.key);

          if (!seriesKeys.has(rowValue.key)) {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              path: [
                "periods",
                periodIndex,
                "data",
                rowIndex,
                "values",
                valueIndex,
                "key",
              ],
              message: "unknown_series_value_key",
            });
          }
        });

        payload.series.forEach(series => {
          if (!rowValueKeys.has(series.key)) {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["periods", periodIndex, "data", rowIndex, "values"],
              message: "missing_series_value_key",
            });
          }
        });
      });
    });
  });

export type TellerAgentChartPayload = z.infer<
  typeof tellerAgentChartPayloadSchema
>;
