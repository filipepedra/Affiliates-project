import {
  getMonthlyAnalysisBaseFill,
  getMonthlyAnalysisOverlayFill,
  normalizeMonthlyAnalysisTotal,
} from "@/components/monthly-analysis";

describe("MonthlyAnalysis fills", () => {
  it("keeps the selected non-overlay bar blue and the others gray", () => {
    expect(
      getMonthlyAnalysisBaseFill({
        hasOverlay: false,
        isSelected: true,
      })
    ).toBe("hsl(var(--primary))");

    expect(
      getMonthlyAnalysisBaseFill({
        hasOverlay: false,
        isSelected: false,
      })
    ).toBe("hsl(var(--secondary))");
  });

  it("highlights the selected overlay bar and mutes the others", () => {
    expect(
      getMonthlyAnalysisBaseFill({
        hasOverlay: true,
        isSelected: true,
      })
    ).toBe("hsl(var(--primary-light))");

    expect(
      getMonthlyAnalysisBaseFill({
        hasOverlay: true,
        isSelected: false,
      })
    ).toBe("hsl(var(--secondary) / 0.65)");

    expect(getMonthlyAnalysisOverlayFill(true)).toBe("hsl(var(--primary))");
    expect(getMonthlyAnalysisOverlayFill(false)).toBe(
      "hsl(var(--muted-foreground) / 0.06)"
    );
  });
});

describe("normalizeMonthlyAnalysisTotal", () => {
  it("normalizes income values to positive totals", () => {
    expect(normalizeMonthlyAnalysisTotal(-250, "income")).toBe(250);
    expect(normalizeMonthlyAnalysisTotal(250, "income")).toBe(250);
  });

  it("keeps non-income totals unchanged", () => {
    expect(normalizeMonthlyAnalysisTotal(-120, "expenses")).toBe(-120);
    expect(normalizeMonthlyAnalysisTotal(-80, "result")).toBe(-80);
  });
});
