import { createTool } from "@mastra/core/tools";
import type { JSONSchema7 } from "json-schema";
import {
  TELLER_AGENT_CHART_MAX_PERIODS,
  TELLER_AGENT_CHART_MAX_ROWS_PER_PERIOD,
  TELLER_AGENT_CHART_MAX_SERIES,
  TELLER_AGENT_CHART_ORIENTATIONS,
  TELLER_AGENT_CHART_TYPES,
  TELLER_AGENT_CHART_VALUE_FORMATS,
  tellerAgentChartPayloadSchema,
  type TellerAgentChartPayload,
} from "@/lib/teller-agent/chart-payload";

const chartXAxisKey = "x";
const chartSeriesKeys = ["value", "value2", "value3", "value4", "value5"];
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
      enum: [chartXAxisKey],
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
            enum: chartSeriesKeys,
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

export type BuildChartToolErrorCode = "invalid_chart_payload";

export class BuildChartToolError extends Error {
  readonly code: BuildChartToolErrorCode;

  constructor(message: string, options?: { cause?: unknown }) {
    super(message, { cause: options?.cause });
    this.name = "BuildChartToolError";
    this.code = "invalid_chart_payload";
  }
}

function summarizeValidationFailure(error: unknown) {
  const firstIssue =
    error &&
    typeof error === "object" &&
    "issues" in error &&
    Array.isArray(error.issues)
      ? error.issues[0]
      : undefined;

  if (
    firstIssue &&
    typeof firstIssue === "object" &&
    "message" in firstIssue &&
    typeof firstIssue.message === "string"
  ) {
    return firstIssue.message;
  }

  return "schema_validation_failed";
}

export function executeBuildChart(input: unknown): TellerAgentChartPayload {
  const parsed = tellerAgentChartPayloadSchema.safeParse(input);

  if (!parsed.success) {
    const failureCode = summarizeValidationFailure(parsed.error);

    console.warn("[teller-agent][build_chart] validation_failed", {
      chartType:
        input && typeof input === "object" && "type" in input
          ? input.type
          : "unknown",
      failureCode,
      periodCount:
        input &&
        typeof input === "object" &&
        "periods" in input &&
        Array.isArray(input.periods)
          ? input.periods.length
          : 0,
      seriesCount:
        input &&
        typeof input === "object" &&
        "series" in input &&
        Array.isArray(input.series)
          ? input.series.length
          : 0,
    });

    throw new BuildChartToolError(
      "Não consegui montar o gráfico porque os dados recebidos não seguem o contrato esperado.",
      { cause: parsed.error }
    );
  }

  console.info("[teller-agent][build_chart] chart_completed", {
    chartType: parsed.data.type,
    periodCount: parsed.data.periods.length,
    seriesCount: parsed.data.series.length,
  });

  return parsed.data;
}

export const buildChartTool = createTool({
  id: "build_chart",
  description:
    "Valida e retorna um payload de grafico para apresentar dados financeiros ja obtidos com get_user_data. Nao consulta banco nem depende de contexto autenticado.",
  inputSchema: buildChartToolInputSchema,
  outputSchema: tellerAgentChartPayloadSchema,
  strict: true,
  toModelOutput: output => output,
  execute: async inputData => executeBuildChart(inputData),
});
