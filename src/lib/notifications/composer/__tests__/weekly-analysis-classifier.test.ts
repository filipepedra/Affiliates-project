/** @jest-environment node */

import type { NotificationSnapshot } from "../../contracts";
import type { HistoricalExpenseBaseline } from "../fetch-monthly-expense-baseline";
import {
  classifyWeeklySnapshotCase,
  buildWeeklyAnalysisPrompt,
  WEEKLY_CASE_THRESHOLDS,
} from "../weekly-analysis-classifier";

// ─── snapshot builder ────────────────────────────────────────────────────────

type SnapshotOverrides = {
  totalExpensesCents?: number;
  prevWeekTotalCents?: number;
  categories?: Array<{ label: string; amountCents: number }>;
  prevCategories?: Array<{ label: string; amountCents: number }>;
  incomeCents?: number;
};

function buildSnapshot(
  overrides: SnapshotOverrides = {}
): NotificationSnapshot {
  const {
    totalExpensesCents = 100_000,
    prevWeekTotalCents,
    categories = [],
    prevCategories = [],
    incomeCents = 0,
  } = overrides;

  return {
    userId: "user-1",
    period: {
      kind: "calendar_week",
      startAt: "2026-03-02T00:00:00-03:00",
      endAt: "2026-03-08T23:59:59-03:00",
      weekDefinition: "monday_to_sunday",
    },
    generatedAt: "2026-03-09T01:00:00.000Z",
    schemaVersion: "1",
    income: {
      status: "available",
      summaryMetrics: [
        {
          key: "total_income",
          label: "Total income",
          unit: "currency_cents",
          value: incomeCents,
        },
      ],
    },
    expenses: {
      status: "available",
      summaryMetrics: [
        {
          key: "total_expenses",
          label: "Total expenses",
          unit: "currency_cents",
          value: totalExpensesCents,
          ...(prevWeekTotalCents !== undefined
            ? { previousValue: prevWeekTotalCents }
            : {}),
        },
      ],
      breakdowns: [
        {
          key: "expense_categories_all",
          label: "All expense categories (current week)",
          items: categories.map((c, i) => ({
            key: c.label,
            label: c.label,
            amount: c.amountCents,
            rank: i + 1,
          })),
        },
        {
          key: "expense_categories_top3",
          label: "Top 3 expense categories",
          items: categories.slice(0, 3).map((c, i) => ({
            key: c.label,
            label: c.label,
            amount: c.amountCents,
            rank: i + 1,
          })),
        },
        {
          key: "expense_categories_all_previous_week",
          label: "All expense categories (previous week)",
          items: prevCategories.map((c, i) => ({
            key: c.label,
            label: c.label,
            amount: c.amountCents,
            rank: i + 1,
          })),
        },
      ],
    },
  };
}

function buildBaseline(
  weeklyAverageCents: number,
  categoryOverrides: Record<string, number> = {}
): HistoricalExpenseBaseline {
  const byCategory: HistoricalExpenseBaseline["byCategory"] = {};
  for (const [label, weeklyAvg] of Object.entries(categoryOverrides)) {
    byCategory[label] = {
      label,
      totalCents: weeklyAvg * 4,
      weeklyAverageCents: weeklyAvg,
    };
  }
  return {
    periodKey: "2026-02",
    totalExpensesCents: weeklyAverageCents * 4,
    weeklyAverageCents,
    byCategory,
  };
}

// ─── tests ───────────────────────────────────────────────────────────────────

describe("classifyWeeklySnapshotCase", () => {
  describe("Case A — no expense transactions", () => {
    it("returns A when total expenses is zero", () => {
      const snapshot = buildSnapshot({ totalExpensesCents: 0 });
      const baseline = buildBaseline(100_000);
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.case).toBe("A");
    });

    it("returns A even when there is a category baseline (no transactions take priority)", () => {
      const snapshot = buildSnapshot({
        totalExpensesCents: 0,
        categories: [],
      });
      const baseline = buildBaseline(100_000, { Restaurantes: 50_000 });
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.case).toBe("A");
    });
  });

  describe("Case B — category anomaly", () => {
    it("returns B when a category is exactly at CATEGORY_ANOMALY_RATIO times the baseline", () => {
      const baseline = buildBaseline(100_000, { Restaurantes: 20_000 });
      const snapshot = buildSnapshot({
        totalExpensesCents: 100_000,
        categories: [{ label: "Restaurantes", amountCents: 40_000 }], // 2.0×
      });
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.case).toBe("B");
      expect(result.anomalousCategory?.label).toBe("Restaurantes");
    });

    it("returns B when category ratio is 2.1x (above threshold)", () => {
      const baseline = buildBaseline(100_000, { Restaurantes: 20_000 });
      const snapshot = buildSnapshot({
        totalExpensesCents: 100_000,
        categories: [{ label: "Restaurantes", amountCents: 42_000 }], // 2.1×
      });
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.case).toBe("B");
    });

    it("does NOT return B when category ratio is below CATEGORY_ANOMALY_RATIO", () => {
      const baseline = buildBaseline(100_000, { Restaurantes: 20_000 });
      const snapshot = buildSnapshot({
        totalExpensesCents: 100_000,
        categories: [{ label: "Restaurantes", amountCents: 39_900 }], // 1.999×
      });
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.case).not.toBe("B");
    });

    it("Case B wins over Case D (category anomaly but low total)", () => {
      // Total = 40% of baseline (D condition), but one category is 3× its baseline (B condition)
      const baseline = buildBaseline(100_000, { Mercado: 30_000 });
      const snapshot = buildSnapshot({
        totalExpensesCents: 40_000, // 0.4× baseline → D condition
        categories: [{ label: "Mercado", amountCents: 90_000 }], // 3× baseline → B condition
      });
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.case).toBe("B");
      expect(result.totalBelowPatternWhileCategoryAnomalous).toBe(true);
    });

    it("Case B wins over Case C (category anomaly and high total)", () => {
      const baseline = buildBaseline(100_000, { Restaurantes: 10_000 });
      const snapshot = buildSnapshot({
        totalExpensesCents: 160_000, // 1.6× → C condition
        categories: [{ label: "Restaurantes", amountCents: 30_000 }], // 3× → B condition
      });
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.case).toBe("B");
      expect(result.totalBelowPatternWhileCategoryAnomalous).toBe(false);
    });

    it("picks the most anomalous category when multiple qualify", () => {
      const baseline = buildBaseline(200_000, {
        Restaurantes: 20_000,
        Mercado: 10_000,
      });
      const snapshot = buildSnapshot({
        totalExpensesCents: 200_000,
        categories: [
          { label: "Restaurantes", amountCents: 50_000 }, // 2.5×
          { label: "Mercado", amountCents: 50_000 }, // 5× — highest ratio
        ],
      });
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.case).toBe("B");
      expect(result.anomalousCategory?.label).toBe("Mercado");
    });
  });

  describe("Case C — total much above baseline", () => {
    it("returns C when total is exactly at TOTAL_HIGH_RATIO", () => {
      const baseline = buildBaseline(100_000);
      const snapshot = buildSnapshot({ totalExpensesCents: 150_000 }); // 1.5×
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.case).toBe("C");
    });

    it("returns C when total is above TOTAL_HIGH_RATIO", () => {
      const baseline = buildBaseline(100_000);
      const snapshot = buildSnapshot({ totalExpensesCents: 160_000 }); // 1.6×
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.case).toBe("C");
    });

    it("does NOT return C when total is just below TOTAL_HIGH_RATIO", () => {
      const baseline = buildBaseline(100_000);
      const snapshot = buildSnapshot({ totalExpensesCents: 149_900 }); // 1.499×
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.case).toBe("E");
    });
  });

  describe("Case D — economic week", () => {
    it("returns D when total is exactly at TOTAL_LOW_RATIO", () => {
      const baseline = buildBaseline(100_000);
      const snapshot = buildSnapshot({ totalExpensesCents: 50_000 }); // 0.5×
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.case).toBe("D");
    });

    it("returns D when total is below TOTAL_LOW_RATIO", () => {
      const baseline = buildBaseline(100_000);
      const snapshot = buildSnapshot({ totalExpensesCents: 40_000 }); // 0.4×
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.case).toBe("D");
    });

    it("does NOT return D when total is just above TOTAL_LOW_RATIO", () => {
      const baseline = buildBaseline(100_000);
      const snapshot = buildSnapshot({ totalExpensesCents: 50_100 }); // 0.501×
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.case).toBe("E");
    });
  });

  describe("Case E — normal week", () => {
    it("returns E when total is within the normal range", () => {
      const baseline = buildBaseline(100_000);
      const snapshot = buildSnapshot({ totalExpensesCents: 100_000 }); // 1.0×
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.case).toBe("E");
    });

    it("returns E when baseline is zero (no historical data for ratio comparison)", () => {
      const baseline = buildBaseline(0); // zero average
      const snapshot = buildSnapshot({ totalExpensesCents: 100_000 });
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.case).toBe("E");
    });
  });

  describe("Cold-start (baseline = null)", () => {
    it("uses previous week as proxy when available, hasHistoricalBaseline=false", () => {
      const snapshot = buildSnapshot({
        totalExpensesCents: 160_000,
        prevWeekTotalCents: 100_000, // proxy baseline → 1.6×, Case C
      });
      const result = classifyWeeklySnapshotCase(snapshot, null);
      expect(result.case).toBe("C");
      expect(result.hasHistoricalBaseline).toBe(false);
      expect(result.weeklyBaselineCents).toBe(100_000);
    });

    it("falls back to Case E when no baseline and no previous week data", () => {
      const snapshot = buildSnapshot({
        totalExpensesCents: 200_000,
        prevWeekTotalCents: 0,
      });
      const result = classifyWeeklySnapshotCase(snapshot, null);
      expect(result.case).toBe("E");
      expect(result.hasHistoricalBaseline).toBe(false);
    });

    it("uses previous week categories for anomaly detection in cold-start", () => {
      const snapshot = buildSnapshot({
        totalExpensesCents: 100_000,
        prevWeekTotalCents: 100_000,
        categories: [{ label: "Restaurantes", amountCents: 60_000 }],
        prevCategories: [{ label: "Restaurantes", amountCents: 20_000 }], // 3×
      });
      const result = classifyWeeklySnapshotCase(snapshot, null);
      expect(result.case).toBe("B");
      expect(result.hasHistoricalBaseline).toBe(false);
      expect(result.anomalousCategory?.label).toBe("Restaurantes");
    });
  });

  describe("Context fields", () => {
    it("populates top3Categories from snapshot breakdowns", () => {
      const baseline = buildBaseline(100_000);
      const snapshot = buildSnapshot({
        totalExpensesCents: 100_000,
        categories: [
          { label: "Restaurantes", amountCents: 50_000 },
          { label: "Mercado", amountCents: 30_000 },
          { label: "Transporte", amountCents: 20_000 },
        ],
      });
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.top3Categories).toHaveLength(3);
      expect(result.top3Categories[0]?.label).toBe("Restaurantes");
    });

    it("includes totalIncomeCents when present", () => {
      const baseline = buildBaseline(100_000);
      const snapshot = buildSnapshot({
        totalExpensesCents: 100_000,
        incomeCents: 500_000,
      });
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.totalIncomeCents).toBe(500_000);
    });

    it("formats periodLabel from snapshot period dates", () => {
      const baseline = buildBaseline(100_000);
      const snapshot = buildSnapshot({ totalExpensesCents: 100_000 });
      const result = classifyWeeklySnapshotCase(snapshot, baseline);
      expect(result.periodLabel).toBe("02/03/2026 a 08/03/2026");
    });
  });
});

describe("buildWeeklyAnalysisPrompt", () => {
  function buildCtx(
    caseId: "A" | "B" | "C" | "D" | "E",
    overrides: Partial<Parameters<typeof buildWeeklyAnalysisPrompt>[0]> = {}
  ) {
    return buildWeeklyAnalysisPrompt({
      case: caseId,
      totalExpensesCents: 180_000,
      weeklyBaselineCents: 120_000,
      hasHistoricalBaseline: true,
      top3Categories: [
        { label: "Restaurantes", amountCents: 75_000 },
        { label: "Mercado", amountCents: 60_000 },
      ],
      totalIncomeCents: 0,
      periodLabel: "02/03/2026 a 08/03/2026",
      totalBelowPatternWhileCategoryAnomalous: false,
      ...overrides,
    });
  }

  it("contains the identified case label", () => {
    const prompt = buildCtx("C");
    expect(prompt).toContain("CASO IDENTIFICADO: C");
  });

  it("contains mandatory output format section", () => {
    const prompt = buildCtx("E");
    expect(prompt).toContain("FORMATO DE SAIDA (JSON):");
    expect(prompt).toContain('"title"');
    expect(prompt).toContain('"summary"');
    expect(prompt).toContain('"highlights"');
  });

  it("contains mandatory tone rule", () => {
    const prompt = buildCtx("D");
    expect(prompt).toContain("TOM OBRIGATORIO:");
  });

  it("contains the period label in the title format line", () => {
    const prompt = buildCtx("E");
    expect(prompt).toContain("02/03/2026 a 08/03/2026");
  });

  it("includes absolute BRL values (never raw percentages)", () => {
    const prompt = buildCtx("C");
    expect(prompt).toContain("R$");
    // Should not contain raw percentages like "150%" or "1.5×"
    expect(prompt).not.toMatch(/\d+%/);
  });

  it("Case B: includes anomalous category details", () => {
    const prompt = buildCtx("B", {
      anomalousCategory: {
        label: "Restaurantes",
        currentCents: 60_000,
        baselineCents: 20_000,
      },
    });
    expect(prompt).toContain("Restaurantes");
    expect(prompt).toContain("CASO IDENTIFICADO: B");
  });

  it("Case B with economy note: mentions total below pattern", () => {
    const prompt = buildCtx("B", {
      totalExpensesCents: 40_000,
      weeklyBaselineCents: 100_000,
      totalBelowPatternWhileCategoryAnomalous: true,
      anomalousCategory: {
        label: "Restaurantes",
        currentCents: 30_000,
        baselineCents: 10_000,
      },
    });
    expect(prompt).toContain("apesar da anomalia de categoria");
  });

  it("uses cold-start label when hasHistoricalBaseline is false", () => {
    const prompt = buildCtx("E", {
      hasHistoricalBaseline: false,
      weeklyBaselineCents: 100_000,
    });
    expect(prompt).toContain("sem historico mensal disponivel");
  });

  it("shows unavailable baseline message when weeklyBaselineCents is 0", () => {
    const prompt = buildCtx("E", {
      weeklyBaselineCents: 0,
      hasHistoricalBaseline: false,
    });
    expect(prompt).toContain("indisponivel");
  });

  it("includes income when present", () => {
    const prompt = buildCtx("E", { totalIncomeCents: 500_000 });
    expect(prompt).toContain("Renda detectada");
  });

  it("does not include income section when income is zero", () => {
    const prompt = buildCtx("E", { totalIncomeCents: 0 });
    expect(prompt).not.toContain("Renda detectada");
  });

  it("contains Part 2 generation instruction", () => {
    const prompt = buildCtx("E");
    expect(prompt).toContain("Com base nos dados acima e no caso identificado");
    expect(prompt).toContain("nunca julgamento");
  });

  it("exports thresholds as constants", () => {
    expect(WEEKLY_CASE_THRESHOLDS.TOTAL_HIGH_RATIO).toBe(1.5);
    expect(WEEKLY_CASE_THRESHOLDS.TOTAL_LOW_RATIO).toBe(0.5);
    expect(WEEKLY_CASE_THRESHOLDS.CATEGORY_ANOMALY_RATIO).toBe(2.0);
  });
});
