import { z } from "zod";

export const TELLER_AGENT_CARTESIAN_CHART_TYPES = [
  "line",
  "bar",
  "stackedBar",
  "area",
  "stackedArea",
] as const;
export const TELLER_AGENT_CHART_TYPES = [
  ...TELLER_AGENT_CARTESIAN_CHART_TYPES,
  "donut",
  "radial",
] as const;
export const TELLER_AGENT_CHART_ORIENTATIONS = [
  "vertical",
  "horizontal",
] as const;
export const TELLER_AGENT_CHART_VALUE_FORMATS = [
  "currency",
  "number",
  "percent",
] as const;
export const TELLER_AGENT_DONUT_CENTER_METRICS = [
  "total",
  "largestSlice",
  "none",
] as const;
export const TELLER_AGENT_CHART_MAX_PERIODS = 3;
export const TELLER_AGENT_CHART_MAX_ROWS_PER_PERIOD = 50;
export const TELLER_AGENT_CHART_MAX_SERIES = 6;
export const TELLER_AGENT_DONUT_MIN_SLICES = 2;
export const TELLER_AGENT_DONUT_MAX_SLICES = 6;
export const TELLER_AGENT_CHART_INTERNAL_X_KEY = "__x";

const RESERVED_CHART_DATA_KEYS = new Set([
  TELLER_AGENT_CHART_INTERNAL_X_KEY,
  "__proto__",
  "constructor",
  "prototype",
]);

// The generic token pattern allows sentinel-shaped values; payload-specific
// reserved-key checks live in superRefine where a token can collide with the
// renderer's internal row key or JavaScript prototype fields.
const SAFE_CHART_KEY_PATTERN = /^[a-zA-Z0-9_-]+$/;
const SAFE_CHART_COLOR_PATTERN =
  /^(#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|(?:rgb|hsl)a?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?(?:\s*,\s*(?:0|1|0?\.\d+|[\d.]+%))?\s*\))$/;

function decodeEscapedUnicodeText(value: string) {
  return value.replace(/\\u([0-9a-fA-F]{4})/g, (_, codePoint: string) =>
    String.fromCharCode(Number.parseInt(codePoint, 16))
  );
}

const chartTextSchema = z.string().min(1).transform(decodeEscapedUnicodeText);
const chartRenderableStringSchema = z
  .string()
  .transform(decodeEscapedUnicodeText);

const chartTokenSchema = z
  .string()
  .min(1)
  .regex(SAFE_CHART_KEY_PATTERN, "invalid_chart_key");

const chartColorSchema = z
  .string()
  .min(1)
  .regex(SAFE_CHART_COLOR_PATTERN, "invalid_series_color");

const chartRenderableValueSchema = z.union([
  chartRenderableStringSchema,
  z.number().finite(),
  z.boolean(),
]);

const chartNumericValueSchema = z
  .number({ invalid_type_error: "non_numeric_series_value" })
  .finite("non_numeric_series_value");

const nonNegativeNumericValueSchema = z
  .number({ invalid_type_error: "non_numeric_series_value" })
  .finite("non_numeric_series_value")
  .min(0, "negative_chart_value");

const positiveNumericValueSchema = z
  .number({ invalid_type_error: "non_numeric_series_value" })
  .finite("non_numeric_series_value")
  .gt(0, "non_positive_max_value");

const chartSeriesSchema = z
  .object({
    key: chartTokenSchema,
    label: chartTextSchema,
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

const cartesianPeriodSchema = z
  .object({
    key: z.string().min(1),
    label: chartTextSchema,
    data: z
      .array(chartDataRowSchema)
      .min(1)
      .max(TELLER_AGENT_CHART_MAX_ROWS_PER_PERIOD, "too_many_chart_rows"),
  })
  .strict();

const donutSliceSchema = z
  .object({
    key: chartTokenSchema,
    label: chartTextSchema,
    value: nonNegativeNumericValueSchema,
    color: chartColorSchema.optional(),
  })
  .strict();

const donutPeriodSchema = z
  .object({
    key: z.string().min(1),
    label: chartTextSchema,
    slices: z
      .array(donutSliceSchema)
      .min(TELLER_AGENT_DONUT_MIN_SLICES, "too_few_donut_slices")
      .max(TELLER_AGENT_DONUT_MAX_SLICES, "too_many_donut_slices"),
  })
  .strict();

const radialPeriodSchema = z
  .object({
    key: z.string().min(1),
    label: chartTextSchema,
    value: nonNegativeNumericValueSchema,
    maxValue: positiveNumericValueSchema,
  })
  .strict();

const sharedPayloadFields = {
  title: chartTextSchema,
  valueFormat: z.enum(TELLER_AGENT_CHART_VALUE_FORMATS),
  defaultPeriodKey: z.string().min(1),
} as const;

function validateUniquePeriods(
  periods: Array<{ key: string }>,
  defaultPeriodKey: string,
  context: z.RefinementCtx
) {
  const periodKeys = new Set<string>();

  periods.forEach((period, periodIndex) => {
    if (periodKeys.has(period.key)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["periods", periodIndex, "key"],
        message: "duplicate_period_key",
      });
    }

    periodKeys.add(period.key);
  });

  if (!periodKeys.has(defaultPeriodKey)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["defaultPeriodKey"],
      message: "default_period_not_found",
    });
  }
}

function isReservedChartDataKey(key: string) {
  return RESERVED_CHART_DATA_KEYS.has(key);
}

function validateCartesianPayload(
  payload: z.infer<typeof cartesianPayloadBaseSchema>,
  context: z.RefinementCtx
) {
  validateUniquePeriods(payload.periods, payload.defaultPeriodKey, context);

  if (
    ["line", "area", "stackedArea"].includes(payload.type) &&
    payload.orientation === "horizontal"
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["orientation"],
      message: "horizontal_orientation_requires_bar_chart",
    });
  }

  if (payload.type === "stackedArea" && payload.series.length < 2) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["series"],
      message: "stacked_area_requires_multiple_series",
    });
  }

  const seriesKeys = new Set<string>();

  payload.series.forEach((series, seriesIndex) => {
    if (isReservedChartDataKey(series.key)) {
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
    if (
      ["area", "stackedArea"].includes(payload.type) &&
      period.data.length < 3
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["periods", periodIndex, "data"],
        message: "area_requires_at_least_three_rows",
      });
    }

    period.data.forEach((row, rowIndex) => {
      const rowValueKeys = new Set<string>();

      row.values.forEach((rowValue, valueIndex) => {
        if (isReservedChartDataKey(rowValue.key)) {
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
            message: "reserved_series_key",
          });
        }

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
}

function validateDonutPayload(
  payload: z.infer<typeof donutPayloadBaseSchema>,
  context: z.RefinementCtx
) {
  validateUniquePeriods(payload.periods, payload.defaultPeriodKey, context);

  payload.periods.forEach((period, periodIndex) => {
    const sliceKeys = new Set<string>();
    let total = 0;

    period.slices.forEach((slice, sliceIndex) => {
      if (isReservedChartDataKey(slice.key)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["periods", periodIndex, "slices", sliceIndex, "key"],
          message: "reserved_slice_key",
        });
      }

      if (sliceKeys.has(slice.key)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["periods", periodIndex, "slices", sliceIndex, "key"],
          message: "duplicate_slice_key",
        });
      }

      sliceKeys.add(slice.key);
      total += slice.value;
    });

    if (total <= 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["periods", periodIndex, "slices"],
        message: "donut_total_must_be_positive",
      });
    }
  });
}

const cartesianPayloadBaseSchema = z
  .object({
    type: z.enum(TELLER_AGENT_CARTESIAN_CHART_TYPES),
    ...sharedPayloadFields,
    xAxisLabel: chartTextSchema,
    orientation: z.enum(TELLER_AGENT_CHART_ORIENTATIONS).optional(),
    series: z
      .array(chartSeriesSchema)
      .min(1)
      .max(TELLER_AGENT_CHART_MAX_SERIES, "too_many_chart_series"),
    periods: z
      .array(cartesianPeriodSchema)
      .min(1)
      .max(TELLER_AGENT_CHART_MAX_PERIODS),
  })
  .strict();

const donutPayloadBaseSchema = z
  .object({
    type: z.literal("donut"),
    ...sharedPayloadFields,
    centerMetric: z.enum(TELLER_AGENT_DONUT_CENTER_METRICS).default("total"),
    periods: z
      .array(donutPeriodSchema)
      .min(1)
      .max(TELLER_AGENT_CHART_MAX_PERIODS),
  })
  .strict();

const radialPayloadBaseSchema = z
  .object({
    type: z.literal("radial"),
    ...sharedPayloadFields,
    label: chartTextSchema,
    color: chartColorSchema.optional(),
    periods: z
      .array(radialPeriodSchema)
      .min(1)
      .max(TELLER_AGENT_CHART_MAX_PERIODS),
  })
  .strict();

export const cartesianChartPayloadSchema =
  cartesianPayloadBaseSchema.superRefine(validateCartesianPayload);
export const donutChartPayloadSchema =
  donutPayloadBaseSchema.superRefine(validateDonutPayload);
export const radialChartPayloadSchema = radialPayloadBaseSchema.superRefine(
  (payload, context) =>
    validateUniquePeriods(payload.periods, payload.defaultPeriodKey, context)
);

export type CartesianChartPayload = z.infer<typeof cartesianChartPayloadSchema>;
export type DonutChartPayload = z.infer<typeof donutChartPayloadSchema>;
export type RadialChartPayload = z.infer<typeof radialChartPayloadSchema>;
export type TellerAgentChartPayload =
  | CartesianChartPayload
  | DonutChartPayload
  | RadialChartPayload;

const providerSafePeriodSchema = z
  .object({
    key: z.string().min(1),
    label: z.string().min(1),
    data: z
      .array(chartDataRowSchema)
      .min(1)
      .max(TELLER_AGENT_CHART_MAX_ROWS_PER_PERIOD, "too_many_chart_rows")
      .optional(),
    slices: z
      .array(donutSliceSchema)
      .min(TELLER_AGENT_DONUT_MIN_SLICES, "too_few_donut_slices")
      .max(TELLER_AGENT_DONUT_MAX_SLICES, "too_many_donut_slices")
      .optional(),
    value: nonNegativeNumericValueSchema.optional(),
    maxValue: positiveNumericValueSchema.optional(),
  })
  .strict();

const providerSafeChartPayloadBaseSchema = z
  .object({
    type: z.enum(TELLER_AGENT_CHART_TYPES),
    ...sharedPayloadFields,
    xAxisLabel: chartTextSchema.optional(),
    orientation: z.enum(TELLER_AGENT_CHART_ORIENTATIONS).optional(),
    series: z
      .array(chartSeriesSchema)
      .min(1)
      .max(TELLER_AGENT_CHART_MAX_SERIES, "too_many_chart_series")
      .optional(),
    centerMetric: z.enum(TELLER_AGENT_DONUT_CENTER_METRICS).optional(),
    label: chartTextSchema.optional(),
    color: chartColorSchema.optional(),
    periods: z
      .array(providerSafePeriodSchema)
      .min(1)
      .max(TELLER_AGENT_CHART_MAX_PERIODS),
  })
  .strict();

function formatInferredSeriesLabel(key: string) {
  const label = key.replace(/[-_]+/g, " ").trim();

  return label ? `${label.charAt(0).toUpperCase()}${label.slice(1)}` : "Valor";
}

function getSingleCartesianValueKey(
  periods: z.infer<typeof providerSafeChartPayloadBaseSchema>["periods"]
) {
  const valueKeys = new Set<string>();

  for (const period of periods) {
    if (!period.data) {
      return null;
    }

    for (const row of period.data) {
      row.values.forEach(value => valueKeys.add(value.key));
    }
  }

  return valueKeys.size === 1 ? [...valueKeys][0] : null;
}

function getFallbackCartesianXAxisLabel(
  payload: z.infer<typeof providerSafeChartPayloadBaseSchema>
) {
  if (payload.type === "bar" || payload.type === "stackedBar") {
    return payload.orientation === "horizontal" ? "Categoria" : "Eixo X";
  }

  return "Período";
}

function normalizeProviderSafePayloadForVariant(
  payload: z.infer<typeof providerSafeChartPayloadBaseSchema>
) {
  if (payload.type === "donut") {
    return payload;
  }

  if (payload.type === "radial") {
    return payload.label ? payload : { ...payload, label: payload.title };
  }

  const { color } = payload;
  const cartesianPayload = { ...payload };

  delete cartesianPayload.centerMetric;
  delete cartesianPayload.color;
  delete cartesianPayload.label;

  let series = payload.series;

  if (!series) {
    const inferredSeriesKey = getSingleCartesianValueKey(payload.periods);

    if (!inferredSeriesKey) {
      return cartesianPayload;
    }

    series = [
      {
        key: inferredSeriesKey,
        label: formatInferredSeriesLabel(inferredSeriesKey),
        ...(color ? { color } : {}),
      },
    ];
  } else if (color && series.length > 0 && !series[0]?.color) {
    series = series.map((item, index) =>
      index === 0 ? { ...item, color } : item
    );
  }

  return {
    ...cartesianPayload,
    xAxisLabel:
      cartesianPayload.xAxisLabel ?? getFallbackCartesianXAxisLabel(payload),
    series,
  };
}

function parseChartPayloadVariant(
  payload: z.infer<typeof providerSafeChartPayloadBaseSchema>
) {
  const normalizedPayload = normalizeProviderSafePayloadForVariant(payload);

  if (normalizedPayload.type === "donut") {
    return donutChartPayloadSchema.safeParse(normalizedPayload);
  }

  if (normalizedPayload.type === "radial") {
    return radialChartPayloadSchema.safeParse(normalizedPayload);
  }

  return cartesianChartPayloadSchema.safeParse(normalizedPayload);
}

export const tellerAgentChartPayloadSchema = providerSafeChartPayloadBaseSchema
  .superRefine((payload, context) => {
    const parsed = parseChartPayloadVariant(payload);

    if (parsed.success) {
      return;
    }

    parsed.error.issues.forEach(issue => context.addIssue(issue));
  })
  .transform((payload, context): TellerAgentChartPayload => {
    const parsed = parseChartPayloadVariant(payload);

    if (parsed.success) {
      return parsed.data;
    }

    parsed.error.issues.forEach(issue => context.addIssue(issue));

    return z.NEVER;
  });
