import {
  evaluateWeeklyDigestFreshness,
  WEEKLY_DIGEST_FRESHNESS_DAYS,
} from "./freshness";

describe("evaluateWeeklyDigestFreshness", () => {
  it("is fresh when the most recent account or card sync is within the threshold", () => {
    const result = evaluateWeeklyDigestFreshness({
      accounts: [
        {
          lastTransactionSync: new Date("2026-03-04T12:00:00.000Z"),
        },
      ],
      creditCards: [],
      now: new Date("2026-03-09T12:00:00.000Z"),
    });

    expect(result).toEqual(
      expect.objectContaining({
        status: "fresh",
        freshnessDays: WEEKLY_DIGEST_FRESHNESS_DAYS,
        latestTransactionSyncAt: new Date("2026-03-04T12:00:00.000Z"),
      })
    );
  });

  it("is stale when no transaction sync timestamps exist", () => {
    const result = evaluateWeeklyDigestFreshness({
      accounts: [],
      creditCards: [],
      now: new Date("2026-03-09T12:00:00.000Z"),
    });

    expect(result).toEqual(
      expect.objectContaining({
        status: "stale",
        latestTransactionSyncAt: null,
        freshnessDays: WEEKLY_DIGEST_FRESHNESS_DAYS,
      })
    );
  });

  it("is stale when accounts exist but every sync timestamp is null", () => {
    const result = evaluateWeeklyDigestFreshness({
      accounts: [
        {
          lastTransactionSync: null,
        },
      ],
      creditCards: [],
      now: new Date("2026-03-09T12:00:00.000Z"),
    });

    expect(result).toEqual(
      expect.objectContaining({
        status: "stale",
        latestTransactionSyncAt: null,
        freshnessDays: WEEKLY_DIGEST_FRESHNESS_DAYS,
      })
    );
  });

  it("is stale when all transaction sync timestamps are older than the threshold", () => {
    const result = evaluateWeeklyDigestFreshness({
      accounts: [
        {
          lastTransactionSync: new Date("2026-03-02T12:00:00.000Z"),
        },
      ],
      creditCards: [
        {
          lastTransactionSync: new Date("2026-03-01T12:00:00.000Z"),
        },
      ],
      now: new Date("2026-03-09T12:00:00.000Z"),
    });

    expect(result.status).toBe("stale");
    expect(result.latestTransactionSyncAt).toEqual(
      new Date("2026-03-02T12:00:00.000Z")
    );
  });

  it("is stale at the exact six day cutoff", () => {
    const result = evaluateWeeklyDigestFreshness({
      accounts: [
        {
          lastTransactionSync: new Date("2026-03-03T00:00:00.000Z"),
        },
      ],
      creditCards: [],
      now: new Date("2026-03-09T12:00:00.000Z"),
    });

    expect(result).toEqual(
      expect.objectContaining({
        status: "stale",
        latestTransactionSyncAt: new Date("2026-03-03T00:00:00.000Z"),
      })
    );
  });

  it("uses the newest sync timestamp across accounts and credit cards", () => {
    const result = evaluateWeeklyDigestFreshness({
      accounts: [
        {
          lastTransactionSync: new Date("2026-03-04T12:00:00.000Z"),
        },
      ],
      creditCards: [
        {
          lastTransactionSync: new Date("2026-03-08T12:00:00.000Z"),
        },
      ],
      now: new Date("2026-03-09T12:00:00.000Z"),
    });

    expect(result).toEqual(
      expect.objectContaining({
        status: "fresh",
        latestTransactionSyncAt: new Date("2026-03-08T12:00:00.000Z"),
      })
    );
  });
});
