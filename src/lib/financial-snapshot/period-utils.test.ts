import {
  getCurrentIsoWeekStart,
  getPeriodKey,
  getPreviousPeriodKey,
  listRetentionPeriods,
  resolveSnapshotPeriod,
} from "./period-utils";

describe("financial snapshot period utils", () => {
  test("builds day key in Sao Paulo timezone", () => {
    expect(getPeriodKey("DAY", new Date("2026-04-29T02:30:00.000Z"))).toBe(
      "2026-04-28"
    );
  });

  test("builds month key in Sao Paulo timezone", () => {
    expect(getPeriodKey("MONTH", new Date("2026-05-01T02:30:00.000Z"))).toBe(
      "2026-04"
    );
  });

  test("builds year key in Sao Paulo timezone", () => {
    expect(getPeriodKey("YEAR", new Date("2026-01-01T02:30:00.000Z"))).toBe(
      "2025"
    );
  });

  test("builds ISO week key across year boundary", () => {
    expect(getPeriodKey("WEEK", new Date("2026-01-01T12:00:00.000Z"))).toBe(
      "2026-W01"
    );
  });

  test("resolves day boundaries as UTC instants for Sao Paulo local day", () => {
    const period = resolveSnapshotPeriod("DAY", "2026-04-29");
    expect(period.periodStart.toISOString()).toBe("2026-04-29T03:00:00.000Z");
    expect(period.periodEnd.toISOString()).toBe("2026-04-30T03:00:00.000Z");
  });

  test("resolves week boundaries Monday to Monday", () => {
    const period = resolveSnapshotPeriod("WEEK", "2026-W18");
    expect(period.periodStart.toISOString()).toBe("2026-04-27T03:00:00.000Z");
    expect(period.periodEnd.toISOString()).toBe("2026-05-04T03:00:00.000Z");
  });

  test("resolves month boundaries", () => {
    const period = resolveSnapshotPeriod("MONTH", "2026-04");
    expect(period.periodStart.toISOString()).toBe("2026-04-01T03:00:00.000Z");
    expect(period.periodEnd.toISOString()).toBe("2026-05-01T03:00:00.000Z");
  });

  test("resolves December month boundary into next year", () => {
    const period = resolveSnapshotPeriod("MONTH", "2026-12");
    expect(period.periodEnd.toISOString()).toBe("2027-01-01T03:00:00.000Z");
  });

  test("resolves year boundaries", () => {
    const period = resolveSnapshotPeriod("YEAR", "2026");
    expect(period.periodStart.toISOString()).toBe("2026-01-01T03:00:00.000Z");
    expect(period.periodEnd.toISOString()).toBe("2027-01-01T03:00:00.000Z");
  });

  test("gets previous day key", () => {
    expect(getPreviousPeriodKey("DAY", "2026-05-01")).toBe("2026-04-30");
  });

  test("gets previous week key across year boundary", () => {
    expect(getPreviousPeriodKey("WEEK", "2026-W01")).toBe("2025-W52");
  });

  test("gets previous month key across year boundary", () => {
    expect(getPreviousPeriodKey("MONTH", "2026-01")).toBe("2025-12");
  });

  test("gets previous year key", () => {
    expect(getPreviousPeriodKey("YEAR", "2026")).toBe("2025");
  });

  test("lists day retention current plus 29 previous days", () => {
    const periods = listRetentionPeriods(
      "DAY",
      new Date("2026-04-29T12:00:00.000Z")
    );
    expect(periods).toHaveLength(30);
    expect(periods[0].periodKey).toBe("2026-04-29");
    expect(periods[29].periodKey).toBe("2026-03-31");
  });

  test("lists month retention current plus 11 previous months", () => {
    const periods = listRetentionPeriods(
      "MONTH",
      new Date("2026-04-29T12:00:00.000Z")
    );
    expect(periods).toHaveLength(12);
    expect(periods[11].periodKey).toBe("2025-05");
  });

  test("returns current ISO week start", () => {
    expect(
      getCurrentIsoWeekStart(new Date("2026-04-29T12:00:00.000Z")).toISOString()
    ).toBe("2026-04-27T03:00:00.000Z");
  });
});
