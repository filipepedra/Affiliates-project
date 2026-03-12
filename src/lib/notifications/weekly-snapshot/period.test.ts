import {
  getLastCompleteWeeklyPeriod,
  getWeeklyPeriodFromWeekRef,
  shiftWeekRef,
} from "./period";

describe("weekly snapshot period utilities", () => {
  it("returns last complete week from reference instant in Brasilia time", () => {
    const period = getLastCompleteWeeklyPeriod(
      new Date("2026-02-26T15:00:00.000Z")
    );

    expect(period).toEqual({
      kind: "calendar_week",
      weekDefinition: "monday_to_sunday",
      timezone: "America/Sao_Paulo",
      weekRef: "2026-02-16",
      startAt: "2026-02-16T00:00:00.000-03:00",
      endAt: "2026-02-22T23:59:59.999-03:00",
    });
  });

  it("resolves period from valid Monday weekRef", () => {
    const period = getWeeklyPeriodFromWeekRef("2026-02-16");

    expect(period.weekRef).toBe("2026-02-16");
    expect(period.startAt).toBe("2026-02-16T00:00:00.000-03:00");
    expect(period.endAt).toBe("2026-02-22T23:59:59.999-03:00");
    expect(period.kind).toBe("calendar_week");
    expect(period.weekDefinition).toBe("monday_to_sunday");
    expect(period.timezone).toBe("America/Sao_Paulo");
  });

  it("normalizes a Sunday weekRef to Monday canonical weekRef", () => {
    const period = getWeeklyPeriodFromWeekRef("2026-02-22");

    expect(period.weekRef).toBe("2026-02-16");
    expect(period.startAt).toBe("2026-02-16T00:00:00.000-03:00");
    expect(period.endAt).toBe("2026-02-22T23:59:59.999-03:00");
  });

  it("throws on invalid weekRef", () => {
    expect(() => getWeeklyPeriodFromWeekRef("2026-2-15")).toThrow();
    expect(() => getWeeklyPeriodFromWeekRef("2026-13-99")).toThrow();
    expect(() => getWeeklyPeriodFromWeekRef("2026-02-17")).toThrow();
  });

  it("shiftWeekRef navigates by whole weeks", () => {
    expect(shiftWeekRef("2026-02-16", -1)).toBe("2026-02-09");
    expect(shiftWeekRef("2026-02-16", 1)).toBe("2026-02-23");
    expect(shiftWeekRef("2026-02-22", 1)).toBe("2026-02-23");
  });

  it("shiftWeekRef handles cross-year boundaries", () => {
    expect(shiftWeekRef("2025-12-29", 1)).toBe("2026-01-05");
    expect(shiftWeekRef("2026-01-05", -1)).toBe("2025-12-29");
  });

  it("shiftWeekRef throws when the shifted result is outside the supported Date range", () => {
    expect(() => shiftWeekRef("2026-02-16", Number.MAX_SAFE_INTEGER)).toThrow(
      RangeError
    );
  });

  it("keeps month-boundary periods deterministic in Brasilia even with a different process TZ", () => {
    const previousTz = process.env.TZ;

    try {
      process.env.TZ = "UTC";

      const period = getWeeklyPeriodFromWeekRef("2026-03-29");

      expect(period.weekRef).toBe("2026-03-23");
      expect(period.startAt).toBe("2026-03-23T00:00:00.000-03:00");
      expect(period.endAt).toBe("2026-03-29T23:59:59.999-03:00");
    } finally {
      if (previousTz === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = previousTz;
      }
    }
  });
});

