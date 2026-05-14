import { createTool } from "@mastra/core/tools";
import {
  tellerAgentChartPayloadSchema,
  type TellerAgentChartPayload,
} from "@/lib/teller-agent/chart-payload";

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

function getArrayCount(input: unknown, key: string) {
  if (!input || typeof input !== "object" || !(key in input)) {
    return 0;
  }

  const value = (input as Record<string, unknown>)[key];

  return Array.isArray(value) ? value.length : 0;
}

function summarizeInputForLogs(input: unknown) {
  const chartType =
    input && typeof input === "object" && "type" in input
      ? (input as { type?: unknown }).type
      : "unknown";
  const periods =
    input &&
    typeof input === "object" &&
    "periods" in input &&
    Array.isArray((input as { periods?: unknown }).periods)
      ? ((input as { periods: unknown[] }).periods)
      : [];
  const periodCount = periods.length;
  const seriesCount = getArrayCount(input, "series");
  const maxSliceCount = periods.reduce<number>((maxCount, period) => {
    if (!period || typeof period !== "object" || !("slices" in period)) {
      return maxCount;
    }

    const slices = (period as { slices?: unknown }).slices;

    return Array.isArray(slices) ? Math.max(maxCount, slices.length) : maxCount;
  }, 0);

  return maxSliceCount > 0
    ? { chartType, periodCount, seriesCount, maxSliceCount }
    : { chartType, periodCount, seriesCount };
}

function summarizeParsedPayloadForLogs(payload: TellerAgentChartPayload) {
  const summary = {
    chartType: payload.type,
    periodCount: payload.periods.length,
  };

  if (payload.type === "donut") {
    return {
      ...summary,
      maxSliceCount: Math.max(
        ...payload.periods.map(period => period.slices.length)
      ),
    };
  }

  if (payload.type === "radial") {
    return summary;
  }

  return {
    ...summary,
    seriesCount: payload.series.length,
  };
}

export function executeBuildChart(input: unknown): TellerAgentChartPayload {
  const parsed = tellerAgentChartPayloadSchema.safeParse(input);

  if (!parsed.success) {
    const failureCode = summarizeValidationFailure(parsed.error);

    console.warn("[teller-agent][build_chart] validation_failed", {
      ...summarizeInputForLogs(input),
      failureCode,
    });

    throw new BuildChartToolError(
      "Não consegui montar o gráfico porque os dados recebidos não seguem o contrato esperado.",
      { cause: parsed.error }
    );
  }

  console.info(
    "[teller-agent][build_chart] chart_completed",
    summarizeParsedPayloadForLogs(parsed.data)
  );

  return parsed.data;
}

export const buildChartTool = createTool({
  id: "build_chart",
  description:
    'Valida e retorna um payload de grafico para apresentar dados financeiros ja obtidos com get_user_data. Nao consulta banco nem depende de contexto autenticado. Tipos: line, area, stackedArea, bar, stackedBar, donut e radial. Use formatos fixos: cartesianos usam xAxisLabel, series e periods[].data[] com {x, values}; donut usa periods[].slices[] com {key,label,value,color?}; radial usa label e periods[] com {key,label,value,maxValue}. Nao use linhas dinamicas.',
  inputSchema: tellerAgentChartPayloadSchema,
  outputSchema: tellerAgentChartPayloadSchema,
  strict: true,
  toModelOutput: output => output,
  execute: async inputData => executeBuildChart(inputData),
});
