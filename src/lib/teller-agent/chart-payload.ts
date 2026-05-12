import type { JSONSchema7 } from "json-schema";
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
export const TELLER_AGENT_CHART_MODEL_X_AXIS_KEY = "x";
export const TELLER_AGENT_CHART_MODEL_SERIES_KEYS = [
  "value",
  "value2",
  "value3",
  "value4",
  "value5",
] as const;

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

const chartDataRowSchema = z.record(z.string(), chartRenderableValueSchema);

const chartTokenSchemaDescription =
  "Use the fixed model-facing chart keys only: xAxisKey must be 'x', and series keys must be value, value2, value3, value4, or value5.";

const chartDataRowModelSchema: JSONSchema7 = {
  type: "object",
  description:
    "A flat chart row. Put the x-axis label/value in x, and numeric series values in value, value2, value3, value4, or value5 according to series[].key.",
  properties: {
    x: {
      type: ["string", "number", "boolean"],
    },
    value: {
      type: "number",
    },
    value2: {
      type: "number",
    },
    value3: {
      type: "number",
    },
    value4: {
      type: "number",
    },
    value5: {
      type: "number",
    },
  },
  required: ["x"],
  additionalProperties: false,
};

export const buildChartToolInputSchema: JSONSchema7 = {
  type: "object",
  properties: {
    type: {
      type: "string",
      enum: [...TELLER_AGENT_CHART_TYPES],
    },
    title: {
      type: "string",
      minLength: 1,
    },
    xAxisKey: {
      type: "string",
      enum: [TELLER_AGENT_CHART_MODEL_X_AXIS_KEY],
      description: chartTokenSchemaDescription,
    },
    valueFormat: {
      type: "string",
      enum: [...TELLER_AGENT_CHART_VALUE_FORMATS],
    },
    orientation: {
      type: "string",
      enum: [...TELLER_AGENT_CHART_ORIENTATIONS],
    },
    series: {
      type: "array",
      minItems: 1,
      maxItems: TELLER_AGENT_CHART_MAX_SERIES,
      items: {
        type: "object",
        properties: {
          key: {
            type: "string",
            enum: [...TELLER_AGENT_CHART_MODEL_SERIES_KEYS],
            description: chartTokenSchemaDescription,
          },
          label: {
            type: "string",
            minLength: 1,
          },
          color: {
            type: "string",
            minLength: 1,
            description: "Optional CSS hex, rgb, rgba, hsl, or hsla color.",
          },
        },
        required: ["key", "label"],
        additionalProperties: false,
      },
    },
    defaultPeriodKey: {
      type: "string",
      minLength: 1,
    },
    periods: {
      type: "array",
      minItems: 1,
      maxItems: TELLER_AGENT_CHART_MAX_PERIODS,
      items: {
        type: "object",
        properties: {
          key: {
            type: "string",
            minLength: 1,
          },
          label: {
            type: "string",
            minLength: 1,
          },
          data: {
            type: "array",
            minItems: 1,
            maxItems: TELLER_AGENT_CHART_MAX_ROWS_PER_PERIOD,
            items: chartDataRowModelSchema,
          },
        },
        required: ["key", "label", "data"],
        additionalProperties: false,
      },
    },
  },
  required: [
    "type",
    "title",
    "xAxisKey",
    "valueFormat",
    "series",
    "defaultPeriodKey",
    "periods",
  ],
  additionalProperties: false,
};

export const tellerAgentChartPayloadSchema = z
  .object({
    type: z.enum(TELLER_AGENT_CHART_TYPES),
    title: z.string().min(1),
    xAxisKey: chartTokenSchema,
    valueFormat: z.enum(TELLER_AGENT_CHART_VALUE_FORMATS),
    orientation: z.enum(TELLER_AGENT_CHART_ORIENTATIONS).optional(),
    series: z
      .array(
        z.object({
          key: chartTokenSchema,
          label: z.string().min(1),
          color: chartColorSchema.optional(),
        })
      )
      .min(1)
      .max(TELLER_AGENT_CHART_MAX_SERIES, "too_many_chart_series"),
    defaultPeriodKey: z.string().min(1),
    periods: z
      .array(
        z.object({
          key: z.string().min(1),
          label: z.string().min(1),
          data: z
            .array(chartDataRowSchema)
            .min(1)
            .max(TELLER_AGENT_CHART_MAX_ROWS_PER_PERIOD, "too_many_chart_rows"),
        })
      )
      .min(1)
      .max(TELLER_AGENT_CHART_MAX_PERIODS),
  })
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
