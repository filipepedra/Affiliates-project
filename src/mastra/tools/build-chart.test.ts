/** @jest-environment node */

import {
  buildChartTool,
  BuildChartToolError,
  executeBuildChart,
} from "./build-chart";
import type { TellerAgentChartPayload } from "@/lib/teller-agent/chart-payload";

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

  it("does not require an authenticated request context", async () => {
    await expect(
      buildChartTool.execute?.(basePayload, {} as never)
    ).resolves.toMatchObject({
      type: "line",
      defaultPeriodKey: "last_3_months",
    });
  });
});
