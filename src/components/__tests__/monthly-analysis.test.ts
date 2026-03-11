import {
  getMonthlyAnalysisBaseFill,
  getMonthlyAnalysisOverlayFill,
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
