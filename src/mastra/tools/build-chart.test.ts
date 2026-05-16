/** @jest-environment node */

import { zodSchema } from "ai";
import {
  buildChartTool,
  BuildChartToolError,
  executeBuildChart,
} from "./build-chart";
import {
  TELLER_AGENT_CHART_INTERNAL_X_KEY,
  tellerAgentChartPayloadSchema,
  type TellerAgentChartPayload,
} from "@/lib/teller-agent/chart-payload";

const basePayload: TellerAgentChartPayload = {
  type: "line",
  title: "Gastos por mês",
  xAxisLabel: "Mês",
  valueFormat: "currency",
  series: [
    { key: "expenses", label: "Gastos" },
    { key: "income", label: "Entradas" },
  ],
  defaultPeriodKey: "last_3_months",
  periods: [
    {
      key: "last_3_months",
      label: "3 meses",
      data: [
        {
          x: "Jan",
          values: [
            { key: "expenses", value: 1200 },
            { key: "income", value: 1800 },
          ],
        },
        {
          x: "Fev",
          values: [
            { key: "expenses", value: 980 },
            { key: "income", value: 1700 },
          ],
        },
      ],
    },
  ],
};

function getBuildChartError(input: unknown) {
  try {
    executeBuildChart(input);
  } catch (error) {
    expect(error).toBeInstanceOf(BuildChartToolError);
    return error as BuildChartToolError;
  }

  throw new Error("Expected build_chart execution to fail");
}

function expectFailureCode(input: unknown, failureCode: string) {
  getBuildChartError(input);

  expect(console.warn).toHaveBeenCalledWith(
    "[teller-agent][build_chart] validation_failed",
    expect.objectContaining({ failureCode })
  );
}

function collectObjectAdditionalProperties(schema: unknown): unknown[] {
  if (!schema || typeof schema !== "object") {
    return [];
  }

  const current = schema as Record<string, unknown>;
  const matches =
    current.additionalProperties &&
    typeof current.additionalProperties === "object"
      ? [current.additionalProperties]
      : [];

  return [
    ...matches,
    ...Object.values(current).flatMap(value =>
      Array.isArray(value)
        ? value.flatMap(item => collectObjectAdditionalProperties(item))
        : collectObjectAdditionalProperties(value)
    ),
  ];
}

function collectEmptySchemas(schema: unknown): unknown[] {
  if (!schema || typeof schema !== "object") {
    return [];
  }

  const current = schema as Record<string, unknown>;
  const matches = Object.keys(current).length === 0 ? [current] : [];

  return [
    ...matches,
    ...Object.values(current).flatMap(value =>
      Array.isArray(value)
        ? value.flatMap(item => collectEmptySchemas(item))
        : collectEmptySchemas(value)
    ),
  ];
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

  it("decodes escaped unicode in display text before rendering charts", () => {
    expect(
      executeBuildChart({
        type: "bar",
        title: "Transa\\u00e7\\u00f5es por categoria",
        valueFormat: "number",
        defaultPeriodKey: "current_month",
        xAxisLabel: "Categoria",
        orientation: "horizontal",
        series: [{ key: "count", label: "Transa\\u00e7\\u00f5es" }],
        periods: [
          {
            key: "current_month",
            label: "M\\u00eas atual",
            data: [
              {
                x: "fer\\u00eancias",
                values: [{ key: "count", value: 4 }],
              },
              {
                x: "Sa\\u00fade",
                values: [{ key: "count", value: 3 }],
              },
            ],
          },
        ],
      })
    ).toMatchObject({
      title: "Transações por categoria",
      series: [{ key: "count", label: "Transações" }],
      periods: [
        {
          label: "Mês atual",
          data: [{ x: "ferências" }, { x: "Saúde" }],
        },
      ],
    });
  });

  it("accepts valid area, stackedArea, donut, and radial payloads", () => {
    const threeRowPeriods = [
      {
        ...basePayload.periods[0],
        data: [
          ...basePayload.periods[0].data,
          {
            x: "Mar",
            values: [
              { key: "expenses", value: 1100 },
              { key: "income", value: 1750 },
            ],
          },
        ],
      },
    ];

    expect(
      executeBuildChart({
        ...basePayload,
        type: "area",
        periods: threeRowPeriods,
      })
    ).toMatchObject({ type: "area" });
    expect(
      executeBuildChart({
        ...basePayload,
        type: "stackedArea",
        periods: threeRowPeriods,
      })
    ).toMatchObject({ type: "stackedArea" });
    expect(
      executeBuildChart({
        type: "donut",
        title: "Composição por categoria",
        valueFormat: "currency",
        defaultPeriodKey: "current_month",
        periods: [
          {
            key: "current_month",
            label: "Mês atual",
            slices: [
              { key: "food", label: "Mercado", value: 500, color: "#f97316" },
              { key: "transport", label: "Transporte", value: 200 },
            ],
          },
        ],
      })
    ).toMatchObject({ type: "donut", centerMetric: "total" });
    expect(
      executeBuildChart({
        type: "radial",
        title: "Uso do orçamento",
        label: "Orçamento",
        valueFormat: "currency",
        defaultPeriodKey: "current_month",
        periods: [
          {
            key: "current_month",
            label: "Mês atual",
            value: 800,
            maxValue: 1000,
          },
        ],
      })
    ).toMatchObject({ type: "radial" });
  });

  it("normalizes single-series cartesian payloads that omit series", () => {
    expect(
      executeBuildChart({
        type: "area",
        title: "Evolução mensal de gastos",
        valueFormat: "currency",
        defaultPeriodKey: "last6",
        xAxisLabel: "Mês",
        color: "#6366f1",
        periods: [
          {
            key: "last6",
            label: "Últimos 6 meses",
            data: [
              { x: "Jan", values: [{ key: "gastos", value: 100 }] },
              { x: "Fev", values: [{ key: "gastos", value: 200 }] },
              { x: "Mar", values: [{ key: "gastos", value: 150 }] },
            ],
          },
        ],
      })
    ).toMatchObject({
      type: "area",
      series: [{ key: "gastos", label: "Gastos", color: "#6366f1" }],
    });
  });

  it("normalizes radial payloads that omit label by using the title", () => {
    expect(
      executeBuildChart({
        type: "radial",
        title: "Uso vs média mensal",
        valueFormat: "currency",
        defaultPeriodKey: "last_closed",
        periods: [
          {
            key: "last_closed",
            label: "Abril/2026 vs média 6m",
            value: 8162.23,
            maxValue: 9540.47,
          },
        ],
      })
    ).toMatchObject({
      type: "radial",
      title: "Uso vs média mensal",
      label: "Uso vs média mensal",
    });
  });

  it("normalizes horizontal bar payloads that omit xAxisLabel and include donut-only fields", () => {
    expect(
      executeBuildChart({
        type: "bar",
        title: "Gastos por categoria",
        valueFormat: "currency",
        defaultPeriodKey: "2026-04",
        orientation: "horizontal",
        centerMetric: "none",
        series: [{ key: "total", label: "Gasto no mês" }],
        periods: [
          {
            key: "2026-04",
            label: "Abril/2026",
            data: [
              { x: "Mercado", values: [{ key: "total", value: 2485.39 }] },
            ],
          },
        ],
      })
    ).toMatchObject({
      type: "bar",
      orientation: "horizontal",
      xAxisLabel: "Categoria",
      series: [{ key: "total", label: "Gasto no mês" }],
    });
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

  it("rejects horizontal orientation for line charts", () => {
    expectFailureCode(
      {
        ...basePayload,
        type: "line",
        orientation: "horizontal",
      },
      "horizontal_orientation_requires_bar_chart"
    );
  });

  it("rejects horizontal orientation for area and stackedArea", () => {
    for (const type of ["area", "stackedArea"] as const) {
      expectFailureCode(
        {
          ...basePayload,
          type,
          orientation: "horizontal",
        },
        "horizontal_orientation_requires_bar_chart"
      );
    }
  });

  it("enforces area row minimums and stackedArea series minimum", () => {
    expectFailureCode(
      {
        ...basePayload,
        type: "area",
      },
      "area_requires_at_least_three_rows"
    );
    expectFailureCode(
      {
        ...basePayload,
        type: "stackedArea",
        series: [{ key: "expenses", label: "Gastos" }],
        periods: [
          {
            ...basePayload.periods[0],
            data: [
              { x: "Jan", values: [{ key: "expenses", value: 1200 }] },
              { x: "Fev", values: [{ key: "expenses", value: 980 }] },
              { x: "Mar", values: [{ key: "expenses", value: 1100 }] },
            ],
          },
        ],
      },
      "stacked_area_requires_multiple_series"
    );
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

  it("rejects duplicate series keys", () => {
    expectFailureCode(
      {
        ...basePayload,
        series: [
          { key: "expenses", label: "Gastos" },
          { key: "expenses", label: "Gastos repetidos" },
        ],
      },
      "duplicate_series_key"
    );
  });

  it("accepts up to 6 series for stackedArea composition charts", () => {
    const series = Array.from({ length: 6 }, (_, index) => ({
      key: `series_${index}`,
      label: `Série ${index + 1}`,
    }));

    expect(
      executeBuildChart({
        ...basePayload,
        type: "stackedArea",
        series,
        periods: [
          {
            ...basePayload.periods[0],
            data: [
              ...basePayload.periods[0].data,
              { x: "Mar", values: [] },
            ].map(row => ({
              ...row,
              values: series.map((item, index) => ({
                key: item.key,
                value: index + 1,
              })),
            })),
          },
        ],
      })
    ).toMatchObject({ type: "stackedArea", series });
  });

  it("rejects more than 6 series", () => {
    expectFailureCode(
      {
        ...basePayload,
        series: Array.from({ length: 7 }, (_, index) => ({
          key: `series_${index}`,
          label: `Série ${index + 1}`,
        })),
      },
      "too_many_chart_series"
    );
  });

  it("rejects more than 3 periods", () => {
    expect(() =>
      executeBuildChart({
        ...basePayload,
        periods: Array.from({ length: 4 }, (_, index) => ({
          key: `period_${index}`,
          label: `Periodo ${index}`,
          data: [
            {
              x: "Jan",
              values: [
                { key: "expenses", value: 100 },
                { key: "income", value: 200 },
              ],
            },
          ],
        })),
      })
    ).toThrow(BuildChartToolError);
  });

  it("rejects a default period that is absent from the period list", () => {
    expectFailureCode(
      {
        ...basePayload,
        defaultPeriodKey: "missing",
      },
      "default_period_not_found"
    );
  });

  it("rejects rows missing a declared series value", () => {
    expectFailureCode(
      {
        ...basePayload,
        periods: [
          {
            ...basePayload.periods[0],
            data: [
              {
                x: "Jan",
                values: [{ key: "expenses", value: 1200 }],
              },
            ],
          },
        ],
      },
      "missing_series_value_key"
    );
  });

  it("rejects rows with duplicate values[].key", () => {
    expectFailureCode(
      {
        ...basePayload,
        periods: [
          {
            ...basePayload.periods[0],
            data: [
              {
                x: "Jan",
                values: [
                  { key: "expenses", value: 1200 },
                  { key: "expenses", value: 1300 },
                  { key: "income", value: 1800 },
                ],
              },
            ],
          },
        ],
      },
      "duplicate_series_value_key"
    );
  });

  it("rejects rows with unknown values[].key", () => {
    expectFailureCode(
      {
        ...basePayload,
        periods: [
          {
            ...basePayload.periods[0],
            data: [
              {
                x: "Jan",
                values: [
                  { key: "expenses", value: 1200 },
                  { key: "income", value: 1800 },
                  { key: "unexpected", value: 10 },
                ],
              },
            ],
          },
        ],
      },
      "unknown_series_value_key"
    );
  });

  it("rejects non-numeric series values", () => {
    expectFailureCode(
      {
        ...basePayload,
        periods: [
          {
            ...basePayload.periods[0],
            data: [
              {
                x: "Jan",
                values: [
                  { key: "expenses", value: "1200" },
                  { key: "income", value: 1800 },
                ],
              },
            ],
          },
        ],
      },
      "non_numeric_series_value"
    );
  });

  it("rejects old dynamic row payloads", () => {
    getBuildChartError({
      type: "line",
      title: "Gastos por mês",
      xAxisKey: "month",
      valueFormat: "currency",
      series: [{ key: "expenses", label: "Gastos" }],
      defaultPeriodKey: "last_3_months",
      periods: [
        {
          key: "last_3_months",
          label: "3 meses",
          data: [{ month: "Jan", expenses: 1200 }],
        },
      ],
    });
  });

  it("rejects unsafe chart keys and series colors", () => {
    getBuildChartError({
      ...basePayload,
      series: [{ key: "expenses);color:red", label: "Gastos" }],
    });
    getBuildChartError({
      ...basePayload,
      series: [{ key: TELLER_AGENT_CHART_INTERNAL_X_KEY, label: "Eixo" }],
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

    expect(console.warn).toHaveBeenCalledWith(
      "[teller-agent][build_chart] validation_failed",
      expect.objectContaining({ failureCode: "invalid_chart_key" })
    );
    expect(console.warn).toHaveBeenCalledWith(
      "[teller-agent][build_chart] validation_failed",
      expect.objectContaining({ failureCode: "reserved_series_key" })
    );
    expect(console.warn).toHaveBeenCalledWith(
      "[teller-agent][build_chart] validation_failed",
      expect.objectContaining({ failureCode: "invalid_series_color" })
    );
  });

  it("defaults donut centerMetric to total", () => {
    expect(
      executeBuildChart({
        type: "donut",
        title: "Composição",
        valueFormat: "currency",
        defaultPeriodKey: "current_month",
        periods: [
          {
            key: "current_month",
            label: "Mês atual",
            slices: [
              { key: "food", label: "Mercado", value: 500 },
              { key: "transport", label: "Transporte", value: 200 },
            ],
          },
        ],
      })
    ).toMatchObject({ centerMetric: "total" });
  });

  it("rejects invalid donut slice counts, duplicate keys, negative values, zero totals, and unsafe colors", () => {
    const donutPayload = {
      type: "donut",
      title: "Composição",
      valueFormat: "currency",
      defaultPeriodKey: "current_month",
      periods: [
        {
          key: "current_month",
          label: "Mês atual",
          slices: [
            { key: "food", label: "Mercado", value: 500 },
            { key: "transport", label: "Transporte", value: 200 },
          ],
        },
      ],
    };

    expectFailureCode(
      {
        ...donutPayload,
        periods: [
          {
            key: "current_month",
            label: "Mês atual",
            slices: [{ key: "food", label: "Mercado", value: 500 }],
          },
        ],
      },
      "too_few_donut_slices"
    );
    expectFailureCode(
      {
        ...donutPayload,
        periods: [
          {
            key: "current_month",
            label: "Mês atual",
            slices: [
              { key: "food", label: "Mercado", value: 500 },
              { key: "food", label: "Mercado 2", value: 200 },
            ],
          },
        ],
      },
      "duplicate_slice_key"
    );
    expectFailureCode(
      {
        ...donutPayload,
        periods: [
          {
            key: "current_month",
            label: "Mês atual",
            slices: [
              { key: "food", label: "Mercado", value: -1 },
              { key: "transport", label: "Transporte", value: 200 },
            ],
          },
        ],
      },
      "negative_chart_value"
    );
    expectFailureCode(
      {
        ...donutPayload,
        periods: [
          {
            key: "current_month",
            label: "Mês atual",
            slices: [
              { key: "__x", label: "Reservada", value: 500 },
              { key: "transport", label: "Transporte", value: 200 },
            ],
          },
        ],
      },
      "reserved_slice_key"
    );
    expectFailureCode(
      {
        ...donutPayload,
        periods: [
          {
            key: "current_month",
            label: "Mês atual",
            slices: [
              { key: "food", label: "Mercado", value: 0 },
              { key: "transport", label: "Transporte", value: 0 },
            ],
          },
        ],
      },
      "donut_total_must_be_positive"
    );
    expectFailureCode(
      {
        ...donutPayload,
        periods: [
          {
            key: "current_month",
            label: "Mês atual",
            slices: [
              {
                key: "food",
                label: "Mercado",
                value: 500,
                color: "url(https://example.com/tracker)",
              },
              { key: "transport", label: "Transporte", value: 200 },
            ],
          },
        ],
      },
      "invalid_series_color"
    );
  });

  it("rejects non-finite donut numeric values", () => {
    const donutPayload = {
      type: "donut",
      title: "Composição",
      valueFormat: "currency",
      defaultPeriodKey: "current_month",
      periods: [
        {
          key: "current_month",
          label: "Mês atual",
          slices: [
            { key: "food", label: "Mercado", value: 500 },
            { key: "transport", label: "Transporte", value: 200 },
          ],
        },
      ],
    };

    for (const value of [NaN, Infinity]) {
      expectFailureCode(
        {
          ...donutPayload,
          periods: [
            {
              key: "current_month",
              label: "Mês atual",
              slices: [
                { key: "food", label: "Mercado", value },
                { key: "transport", label: "Transporte", value: 200 },
              ],
            },
          ],
        },
        "non_numeric_series_value"
      );
    }
  });

  it("allows radial overflow above maxValue", () => {
    expect(
      executeBuildChart({
        type: "radial",
        title: "Uso do orçamento",
        label: "Orçamento",
        valueFormat: "currency",
        defaultPeriodKey: "current_month",
        periods: [
          {
            key: "current_month",
            label: "Mês atual",
            value: 1180,
            maxValue: 1000,
          },
        ],
      })
    ).toMatchObject({ type: "radial" });
  });

  it("rejects invalid radial value and maxValue", () => {
    const radialPayload = {
      type: "radial",
      title: "Uso do orçamento",
      label: "Orçamento",
      valueFormat: "currency",
      defaultPeriodKey: "current_month",
      periods: [
        {
          key: "current_month",
          label: "Mês atual",
          value: 800,
          maxValue: 1000,
        },
      ],
    };

    expectFailureCode(
      {
        ...radialPayload,
        periods: [
          {
            key: "current_month",
            label: "Mês atual",
            value: -1,
            maxValue: 1000,
          },
        ],
      },
      "negative_chart_value"
    );
    expectFailureCode(
      {
        ...radialPayload,
        periods: [
          { key: "current_month", label: "Mês atual", value: 800, maxValue: 0 },
        ],
      },
      "non_positive_max_value"
    );
  });

  it("rejects non-finite radial numeric values", () => {
    const radialPayload = {
      type: "radial",
      title: "Uso do orçamento",
      label: "Orçamento",
      valueFormat: "currency",
      defaultPeriodKey: "current_month",
      periods: [
        {
          key: "current_month",
          label: "Mês atual",
          value: 800,
          maxValue: 1000,
        },
      ],
    };

    for (const field of ["value", "maxValue"] as const) {
      for (const value of [NaN, Infinity]) {
        expectFailureCode(
          {
            ...radialPayload,
            periods: [
              {
                key: "current_month",
                label: "Mês atual",
                value: field === "value" ? value : 800,
                maxValue: field === "maxValue" ? value : 1000,
              },
            ],
          },
          "non_numeric_series_value"
        );
      }
    }
  });

  it("logs privacy-safe cartesian data point summaries", () => {
    executeBuildChart({
      ...basePayload,
      periods: [
        basePayload.periods[0],
        {
          key: "last_month",
          label: "Mês anterior",
          data: [
            {
              x: "Mar",
              values: [
                { key: "expenses", value: 1100 },
                { key: "income", value: 1750 },
              ],
            },
          ],
        },
      ],
    });

    expect(console.info).toHaveBeenCalledWith(
      "[teller-agent][build_chart] chart_completed",
      {
        chartType: "line",
        datasetCount: 2,
        maxDataPointCount: 2,
        periodCount: 2,
        seriesCount: 2,
        totalDataPointCount: 3,
      }
    );
  });

  it("logs privacy-safe summaries for donut and radial payloads", () => {
    executeBuildChart({
      type: "donut",
      title: "Composição sensível",
      valueFormat: "currency",
      defaultPeriodKey: "current_month",
      periods: [
        {
          key: "current_month",
          label: "Mês atual",
          slices: [
            { key: "food", label: "Sensitive merchant", value: 500 },
            { key: "transport", label: "Transporte", value: 200 },
          ],
        },
      ],
    });
    executeBuildChart({
      type: "radial",
      title: "Uso sensível",
      label: "Sensitive budget",
      valueFormat: "currency",
      defaultPeriodKey: "current_month",
      periods: [
        {
          key: "current_month",
          label: "Mês atual",
          value: 800,
          maxValue: 1000,
        },
      ],
    });

    expect(console.info).toHaveBeenCalledWith(
      "[teller-agent][build_chart] chart_completed",
      {
        chartType: "donut",
        datasetCount: 1,
        maxSliceCount: 2,
        periodCount: 1,
      }
    );
    expect(console.info).toHaveBeenCalledWith(
      "[teller-agent][build_chart] chart_completed",
      { chartType: "radial", datasetCount: 1, periodCount: 1 }
    );
    expect(
      JSON.stringify((console.info as jest.Mock).mock.calls)
    ).not.toContain("Sensitive");
  });

  it("keeps sensitive donut and radial labels out of validation warnings", () => {
    expectFailureCode(
      {
        type: "donut",
        title: "Composição",
        valueFormat: "currency",
        defaultPeriodKey: "current_month",
        periods: [
          {
            key: "current_month",
            label: "Mês atual",
            slices: [
              { key: "food", label: "transferência X", value: -1 },
              { key: "transport", label: "Transporte", value: 200 },
            ],
          },
        ],
      },
      "negative_chart_value"
    );
    expectFailureCode(
      {
        type: "radial",
        title: "Saldo sigiloso",
        label: "Orçamento",
        valueFormat: "currency",
        defaultPeriodKey: "current_month",
        periods: [
          {
            key: "current_month",
            label: "Mês atual",
            value: -1,
            maxValue: 1000,
          },
        ],
      },
      "negative_chart_value"
    );

    const warningCalls = JSON.stringify((console.warn as jest.Mock).mock.calls);

    expect(warningCalls).not.toContain("transferência X");
    expect(warningCalls).not.toContain("Saldo sigiloso");
  });

  it("rejects more than 50 rows in a period", () => {
    const error = getBuildChartError({
      ...basePayload,
      periods: [
        {
          ...basePayload.periods[0],
          data: Array.from({ length: 51 }, (_, index) => ({
            x: `Mes ${index}`,
            values: [
              { key: "expenses", value: index },
              { key: "income", value: index },
            ],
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

  it("exposes an Anthropic-safe top-level object input schema", () => {
    const jsonSchema = zodSchema(tellerAgentChartPayloadSchema).jsonSchema;

    expect(jsonSchema).toMatchObject({ type: "object" });
    expect(jsonSchema).not.toHaveProperty("anyOf");
    expect(jsonSchema).not.toHaveProperty("oneOf");
    expect(collectObjectAdditionalProperties(jsonSchema)).toEqual([]);
    expect(collectEmptySchemas(jsonSchema)).toEqual([]);
  });

  it("accepts a realistic gastos por categoria payload", () => {
    expect(
      executeBuildChart({
        type: "bar",
        title: "Gastos por categoria",
        xAxisLabel: "Categoria",
        valueFormat: "currency",
        orientation: "horizontal",
        series: [{ key: "expenses", label: "Gastos" }],
        defaultPeriodKey: "current_month",
        periods: [
          {
            key: "current_month",
            label: "Mês atual",
            data: [
              { x: "Mercado", values: [{ key: "expenses", value: 1250.5 }] },
              { x: "Transporte", values: [{ key: "expenses", value: 420 }] },
            ],
          },
        ],
      })
    ).toMatchObject({ title: "Gastos por categoria" });
  });

  it("accepts a realistic evolução mensal payload", () => {
    expect(
      executeBuildChart({
        type: "line",
        title: "Evolução mensal",
        xAxisLabel: "Mês",
        valueFormat: "currency",
        series: [{ key: "expenses", label: "Gastos" }],
        defaultPeriodKey: "last_6_months",
        periods: [
          {
            key: "last_6_months",
            label: "6 meses",
            data: [
              { x: "Jan", values: [{ key: "expenses", value: 1000 }] },
              { x: "Fev", values: [{ key: "expenses", value: 1200 }] },
              { x: "Mar", values: [{ key: "expenses", value: 900 }] },
            ],
          },
        ],
      })
    ).toMatchObject({ type: "line" });
  });

  it("accepts a realistic composição with stackedBar payload", () => {
    expect(
      executeBuildChart({
        type: "stackedBar",
        title: "Composição de gastos",
        xAxisLabel: "Mês",
        valueFormat: "currency",
        series: [
          { key: "fixed", label: "Fixos" },
          { key: "variable", label: "Variáveis" },
        ],
        defaultPeriodKey: "quarter",
        periods: [
          {
            key: "quarter",
            label: "Trimestre",
            data: [
              {
                x: "Jan",
                values: [
                  { key: "fixed", value: 1500 },
                  { key: "variable", value: 800 },
                ],
              },
            ],
          },
        ],
      })
    ).toMatchObject({ type: "stackedBar" });
  });

  it("exposes stable invalid-payload codes and privacy-safe warning metadata", () => {
    const error = getBuildChartError({
      ...basePayload,
      periods: [
        {
          key: "last_3_months",
          label: "3 meses",
          data: [
            {
              x: "Sensitive merchant",
              values: [{ key: "expenses", value: 1200 }],
            },
          ],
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
        datasetCount: 1,
        failureCode: "missing_series_value_key",
        maxDataPointCount: 1,
        periodCount: 1,
        seriesCount: 2,
        totalDataPointCount: 1,
      }
    );
    expect(
      JSON.stringify((console.warn as jest.Mock).mock.calls)
    ).not.toContain("Sensitive merchant");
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

  it("does not require an authenticated request context", async () => {
    await expect(
      buildChartTool.execute?.(basePayload, {} as never)
    ).resolves.toMatchObject({
      type: "line",
      defaultPeriodKey: "last_3_months",
    });
  });

  it("throws instead of returning Mastra validation-error envelopes", async () => {
    await expect(
      buildChartTool.execute?.({ type: "bar" } as never, {} as never)
    ).rejects.toThrow(
      "Não consegui montar o gráfico porque os dados recebidos não seguem o contrato esperado."
    );
  });

  it("omits raw chart payload data from validation causes", () => {
    const error = getBuildChartError({
      ...basePayload,
      series: [{ key: "expenses", label: "Gastos" }],
      periods: [
        {
          key: "last_3_months",
          label: "3 meses",
          data: [
            {
              x: "2026-04",
              values: { expenses: "sensitive raw value" },
            },
          ],
        },
      ],
    });

    expect(error.cause).toEqual({
      code: "invalid_chart_payload",
      message: expect.any(String),
    });
    expect(JSON.stringify(error.cause)).not.toContain("sensitive raw value");
  });
});
