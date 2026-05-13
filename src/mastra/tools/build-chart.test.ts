/** @jest-environment node */

import Ajv from "ajv";
import {
  buildChartTool,
  BuildChartToolError,
  executeBuildChart,
} from "./build-chart";
import {
  buildChartToolInputSchema,
  type TellerAgentChartPayload,
} from "@/lib/teller-agent/chart-payload";

const basePayload: TellerAgentChartPayload = {
  type: "line",
  title: "Gastos por mes",
  xAxisKey: "month",
  valueFormat: "currency",
  series: [{ key: "expenses", label: "Gastos" }],
  defaultPeriodKey: "last_3_months",
  periods: [
    {
      key: "last_3_months",
      label: "3 meses",
      data: [
        { month: "Jan", expenses: 1200 },
        { month: "Fev", expenses: 980 },
      ],
    },
  ],
};

function normalizeAjvPath(error: Ajv.ErrorObject) {
  if ("instancePath" in error) {
    return error;
  }

  const dataPath = "dataPath" in error ? String(error.dataPath) : "";

  return {
    ...error,
    instancePath: dataPath
      .replace(/^\./, "/")
      .replace(/\[(\d+)\]/g, "/$1")
      .replace(/\./g, "/"),
  };
}

function validateModelFacingSchema(input: unknown) {
  const ajv = new Ajv({ allErrors: true });
  const validate = ajv.compile(buildChartToolInputSchema);

  return {
    valid: validate(input),
    errors: validate.errors?.map(normalizeAjvPath) ?? null,
  };
}

function getBuildChartError(input: unknown) {
  try {
    executeBuildChart(input);
  } catch (error) {
    expect(error).toBeInstanceOf(BuildChartToolError);
    return error as BuildChartToolError;
  }

  throw new Error("Expected build_chart execution to fail");
}

describe("build_chart tool", () => {
  beforeEach(() => {
    jest.spyOn(console, "info").mockImplementation(() => undefined);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("accepts valid line, bar, and stackedBar payloads", () => {
    for (const type of ["line", "bar", "stackedBar"] as const) {
      expect(executeBuildChart({ ...basePayload, type })).toMatchObject({
        type,
        title: basePayload.title,
      });
    }
  });

  it("accepts horizontal orientation for bar payloads", () => {
    expect(
      executeBuildChart({
        ...basePayload,
        type: "bar",
        orientation: "horizontal",
      })
    ).toMatchObject({
      type: "bar",
      orientation: "horizontal",
    });
  });

  it("accepts legacy description and explanation fields without returning them", () => {
    const parsed = executeBuildChart({
      ...basePayload,
      description: "Texto antigo abaixo do titulo.",
      explanation: "Texto antigo abaixo do grafico.",
    });

    expect(parsed).not.toHaveProperty("description");
    expect(parsed).not.toHaveProperty("explanation");
  });

  it("rejects unsupported chart types", () => {
    expect(() => executeBuildChart({ ...basePayload, type: "pie" })).toThrow(
      BuildChartToolError
    );
  });

  it("rejects unsupported chart orientations", () => {
    expect(() =>
      executeBuildChart({
        ...basePayload,
        type: "bar",
        orientation: "diagonal",
      })
    ).toThrow(BuildChartToolError);
  });

  it("rejects horizontal orientation for line charts", () => {
    expect(() =>
      executeBuildChart({
        ...basePayload,
        type: "line",
        orientation: "horizontal",
      })
    ).toThrow(BuildChartToolError);
  });

  it("accepts the fixed model-facing JSON Schema without requiring unused value fields", () => {
    const { valid, errors } = validateModelFacingSchema({
      type: "line",
      title: "Gastos por mes",
      xAxisKey: "x",
      valueFormat: "currency",
      series: [{ key: "value2", label: "Gastos" }],
      defaultPeriodKey: "last_3_months",
      periods: [
        {
          key: "last_3_months",
          label: "3 meses",
          data: [
            { x: "Jan", value2: 1200 },
            { x: "Fev", value2: 980 },
          ],
        },
      ],
    });

    expect(errors).toBeNull();
    expect(valid).toBe(true);
  });

  it("rejects legacy dynamic keys in the model-facing JSON Schema", () => {
    const { valid, errors } = validateModelFacingSchema(basePayload);

    expect(valid).toBe(false);
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ instancePath: "/xAxisKey", keyword: "enum" }),
        expect.objectContaining({
          instancePath: "/series/0/key",
          keyword: "enum",
        }),
      ])
    );
  });

  it("keeps provider-facing metadata out of the model-facing JSON Schema", () => {
    expect(buildChartToolInputSchema).not.toHaveProperty("$schema");
  });

  it("rejects more than 5 series in both tool schemas", () => {
    const oversizedSeries = [
      "value",
      "value2",
      "value3",
      "value4",
      "value5",
      "value",
    ].map((key, index) => ({
      key,
      label: `Serie ${index + 1}`,
    }));

    const { valid, errors } = validateModelFacingSchema({
      type: "bar",
      title: "Gastos por categoria",
      xAxisKey: "x",
      valueFormat: "currency",
      series: oversizedSeries,
      defaultPeriodKey: "current_month",
      periods: [
        {
          key: "current_month",
          label: "Mes atual",
          data: [{ x: "Mercado", value: 1200 }],
        },
      ],
    });

    expect(valid).toBe(false);
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          instancePath: "/series",
          keyword: "maxItems",
        }),
      ])
    );

    const error = getBuildChartError({
      ...basePayload,
      series: Array.from({ length: 6 }, (_, index) => ({
        key: `expenses_${index}`,
        label: `Gastos ${index}`,
      })),
      periods: [
        {
          ...basePayload.periods[0],
          data: [
            {
              month: "Jan",
              expenses_0: 100,
              expenses_1: 100,
              expenses_2: 100,
              expenses_3: 100,
              expenses_4: 100,
              expenses_5: 100,
            },
          ],
        },
      ],
    });

    expect(console.warn).toHaveBeenCalledWith(
      "[teller-agent][build_chart] validation_failed",
      expect.objectContaining({ failureCode: "too_many_chart_series" })
    );
    expect(error.code).toBe("invalid_chart_payload");
  });

  it("rejects more than 3 periods", () => {
    expect(() =>
      executeBuildChart({
        ...basePayload,
        periods: Array.from({ length: 4 }, (_, index) => ({
          key: `period_${index}`,
          label: `Periodo ${index}`,
          data: [{ month: "Jan", expenses: 100 }],
        })),
      })
    ).toThrow(BuildChartToolError);
  });

  it("rejects a default period that is absent from the period list", () => {
    expect(() =>
      executeBuildChart({
        ...basePayload,
        defaultPeriodKey: "missing",
      })
    ).toThrow(BuildChartToolError);
  });

  it("rejects series keys absent from datasets", () => {
    expect(() =>
      executeBuildChart({
        ...basePayload,
        periods: [
          {
            key: "last_3_months",
            label: "3 meses",
            data: [{ month: "Jan" }],
          },
        ],
      })
    ).toThrow(BuildChartToolError);
  });

  it("rejects non-renderable values", () => {
    expect(() =>
      executeBuildChart({
        ...basePayload,
        periods: [
          {
            key: "last_3_months",
            label: "3 meses",
            data: [{ month: "Jan", expenses: { nested: 100 } }],
          },
        ],
      })
    ).toThrow(BuildChartToolError);
  });

  it("rejects duplicate series keys", () => {
    expect(() =>
      executeBuildChart({
        ...basePayload,
        series: [
          { key: "expenses", label: "Gastos" },
          { key: "expenses", label: "Gastos repetidos" },
        ],
      })
    ).toThrow(BuildChartToolError);
  });

  it("rejects duplicate period keys", () => {
    const error = getBuildChartError({
      ...basePayload,
      periods: [
        basePayload.periods[0],
        {
          ...basePayload.periods[0],
          label: "3 meses repetido",
        },
      ],
    });

    expect(console.warn).toHaveBeenCalledWith(
      "[teller-agent][build_chart] validation_failed",
      expect.objectContaining({ failureCode: "duplicate_period_key" })
    );
    expect(error.code).toBe("invalid_chart_payload");
  });

  it("rejects unsafe chart keys and series colors", () => {
    getBuildChartError({
      ...basePayload,
      xAxisKey: "month);color:red",
    });
    getBuildChartError({
      ...basePayload,
      xAxisKey: "x;}html{display:none",
    });
    getBuildChartError({
      ...basePayload,
      series: [{ key: "expenses);color:red", label: "Gastos" }],
    });
    getBuildChartError({
      ...basePayload,
      series: [
        {
          key: "expenses",
          label: "Gastos",
          color: "url(https://example.com/tracker)",
        },
      ],
    });
    getBuildChartError({
      ...basePayload,
      series: [
        {
          key: "expenses",
          label: "Gastos",
          color: "red;background:url(x)",
        },
      ],
    });

    expect(console.warn).toHaveBeenCalledWith(
      "[teller-agent][build_chart] validation_failed",
      expect.objectContaining({ failureCode: "invalid_chart_key" })
    );
    expect(console.warn).toHaveBeenCalledWith(
      "[teller-agent][build_chart] validation_failed",
      expect.objectContaining({ failureCode: "invalid_series_color" })
    );
  });

  it("rejects more than 50 rows in a period", () => {
    const error = getBuildChartError({
      ...basePayload,
      periods: [
        {
          ...basePayload.periods[0],
          data: Array.from({ length: 51 }, (_, index) => ({
            month: `Mes ${index}`,
            expenses: index,
          })),
        },
      ],
    });

    expect(console.warn).toHaveBeenCalledWith(
      "[teller-agent][build_chart] validation_failed",
      expect.objectContaining({ failureCode: "too_many_chart_rows" })
    );
    expect(error.code).toBe("invalid_chart_payload");
  });

  it.each([
    [
      "duplicate_series_key",
      {
        ...basePayload,
        series: [
          { key: "expenses", label: "Gastos" },
          { key: "expenses", label: "Gastos repetidos" },
        ],
      },
    ],
    [
      "horizontal_orientation_requires_bar_chart",
      { ...basePayload, orientation: "horizontal" },
    ],
    [
      "non_numeric_series_value",
      {
        ...basePayload,
        periods: [
          {
            ...basePayload.periods[0],
            data: [{ month: "Jan", expenses: "1200" }],
          },
        ],
      },
    ],
    [
      "missing_x_axis_key",
      {
        ...basePayload,
        periods: [
          {
            ...basePayload.periods[0],
            data: [{ expenses: 1200 }],
          },
        ],
      },
    ],
  ])("pins validation failure code %s", (failureCode, input) => {
    getBuildChartError(input);

    expect(console.warn).toHaveBeenCalledWith(
      "[teller-agent][build_chart] validation_failed",
      expect.objectContaining({ failureCode })
    );
  });

  it("exposes stable invalid-payload codes and privacy-safe warning metadata", () => {
    const error = getBuildChartError({
      ...basePayload,
      periods: [
        {
          key: "last_3_months",
          label: "3 meses",
          data: [{ month: "Jan", merchant: "Sensitive merchant" }],
        },
      ],
    });

    expect(error.code).toBe("invalid_chart_payload");
    expect(error.message).toBe(
      "Não consegui montar o gráfico porque os dados recebidos não seguem o contrato esperado."
    );
    expect(console.warn).toHaveBeenCalledWith(
      "[teller-agent][build_chart] validation_failed",
      {
        chartType: "line",
        failureCode: "missing_series_key",
        periodCount: 1,
        seriesCount: 1,
      }
    );
    expect(
      JSON.stringify((console.warn as jest.Mock).mock.calls)
    ).not.toContain("Sensitive merchant");
  });

  it("does not require an authenticated request context", async () => {
    await expect(
      buildChartTool.execute?.(
        {
          ...basePayload,
          xAxisKey: "x",
          series: [{ key: "value", label: "Gastos" }],
          periods: [
            {
              key: "last_3_months",
              label: "3 meses",
              data: [
                { x: "Jan", value: 1200 },
                { x: "Fev", value: 980 },
              ],
            },
          ],
        },
        {} as never
      )
    ).resolves.toMatchObject({
      type: "line",
      defaultPeriodKey: "last_3_months",
    });
  });
});
