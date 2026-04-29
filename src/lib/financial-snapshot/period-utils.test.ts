import {
  getCurrentIsoWeekStart,
  getPeriodKey,
  getPreviousPeriodKey,
  listRetentionPeriods,
  resolveSnapshotPeriod,
} from "./period-utils";
import {
  buildFinancialSnapshot,
  type BuildSnapshotInput,
} from "./build-snapshot";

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

  test("getPreviousPeriodKey correctly crosses Feb 29 on a leap year", () => {
    expect(getPreviousPeriodKey("DAY", "2024-03-01")).toBe("2024-02-29");
  });

  test("getPreviousPeriodKey handles Feb 29 → Feb 28 on a non-leap year", () => {
    expect(getPreviousPeriodKey("DAY", "2025-03-01")).toBe("2025-02-28");
  });

  test("resolves week 53 for a year that has 53 ISO weeks (2020-W53)", () => {
    const period = resolveSnapshotPeriod("WEEK", "2020-W53");
    expect(period.periodStart.toISOString()).toBe("2020-12-28T03:00:00.000Z");
    expect(period.periodEnd.toISOString()).toBe("2021-01-04T03:00:00.000Z");
  });

  test("getPreviousPeriodKey returns 2020-W53 before 2021-W01", () => {
    expect(getPreviousPeriodKey("WEEK", "2021-W01")).toBe("2020-W53");
  });

  test("resolveSnapshotPeriod throws on a malformed DAY key", () => {
    expect(() => resolveSnapshotPeriod("DAY", "2026-13-99")).toThrow(
      "Invalid DAY period key"
    );
  });

  test("resolveSnapshotPeriod throws on a malformed MONTH key", () => {
    expect(() => resolveSnapshotPeriod("MONTH", "2026-00")).toThrow(
      "Invalid MONTH period key"
    );
  });

  test("resolveSnapshotPeriod throws on a malformed YEAR key", () => {
    expect(() => resolveSnapshotPeriod("YEAR", "99999999")).toThrow(
      "Invalid YEAR period key"
    );
  });
});

describe("expenseDeltaPercent edge cases", () => {
  const base: BuildSnapshotInput = {
    userId: "u",
    granularity: "MONTH",
    periodKey: "2026-04",
    periodStart: new Date("2026-04-01T03:00:00.000Z"),
    periodEnd: new Date("2026-05-01T03:00:00.000Z"),
    transactions: [
      {
        id: "t1",
        sourceType: "ACCOUNT",
        transactionId: "t1",
        amount: 50,
        brazilianAmount: null,
        transactionDateTime: new Date("2026-04-10T12:00:00.000Z"),
        creditDebitType: "DEBITO",
        category: null,
        accountId: null,
        bankName: null,
        isInstallment: false,
        chargeIdentificator: null,
      },
    ],
    computedAt: new Date("2026-04-29T12:00:00.000Z"),
  };

  test("expenseDeltaPercent is undefined and expenseDeltaCents is set when previousTotalExpensesCents is 0n", () => {
    const snapshot = buildFinancialSnapshot({
      ...base,
      previousTotalExpensesCents: 0n,
    });
    expect(snapshot.expenseDeltaPercent).toBeUndefined();
    expect(snapshot.expenseDeltaCents).toBe(5000n);
  });

  test("expenseDeltaPercent is undefined when no previous period exists", () => {
    const snapshot = buildFinancialSnapshot({
      ...base,
      previousTotalExpensesCents: undefined,
    });
    expect(snapshot.expenseDeltaPercent).toBeUndefined();
    expect(snapshot.expenseDeltaCents).toBeUndefined();
  });
});
