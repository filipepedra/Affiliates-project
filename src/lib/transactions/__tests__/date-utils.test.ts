import { getCustomMonthPeriods } from "../date-utils";

describe("getCustomMonthPeriods", () => {
  beforeAll(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2025-11-28T12:00:00.000Z"));
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  it("returns December as the latest label when startDay is 21 and today is November 28", () => {
    const periods = getCustomMonthPeriods(6, 21);
    const recent = periods[periods.length - 1];

    expect(periods).toHaveLength(6);
    expect(recent.label).toBe("dezembro");
    expect(recent.start.toISOString()).toBe("2025-11-21T03:00:00.000Z");
    expect(recent.end.toISOString()).toBe("2025-12-21T02:59:59.999Z");
  });

  it("stays in November when startDay is 5 and today is November 28", () => {
    const periods = getCustomMonthPeriods(6, 5);
    const recent = periods[periods.length - 1];

    expect(recent.label).toBe("novembro");
    expect(recent.start.toISOString()).toBe("2025-11-05T03:00:00.000Z");
    expect(recent.end.toISOString()).toBe("2025-12-05T02:59:59.999Z");
  });

  it("allows an explicit reference date to determine the last bar", () => {
    const referenceDate = new Date("2025-11-28T12:00:00-03:00");
    const periods = getCustomMonthPeriods(6, 21, {
      referenceDate,
    });
    const recent = periods[periods.length - 1];

    expect(recent.label).toBe("dezembro");
  });
});
