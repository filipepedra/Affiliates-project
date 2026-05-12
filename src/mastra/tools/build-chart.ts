import { createTool } from "@mastra/core/tools";
import {
  buildChartToolInputSchema,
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
