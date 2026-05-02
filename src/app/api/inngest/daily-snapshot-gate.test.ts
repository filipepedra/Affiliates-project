import { evaluateDailySnapshotRebuildGate } from "./daily-snapshot-gate";

describe("evaluateDailySnapshotRebuildGate", () => {
  it("enables daily snapshot rebuild for Vercel production", () => {
    expect(
      evaluateDailySnapshotRebuildGate({
        vercelEnv: "production",
      })
    ).toEqual({
      enabled: true,
      reason: "VERCEL_ENV=production",
    });
  });

  it("disables daily snapshot rebuild for Vercel preview by default", () => {
    expect(
      evaluateDailySnapshotRebuildGate({
        vercelEnv: "preview",
      })
    ).toEqual({
      enabled: false,
      reason:
        "daily snapshot rebuild is enabled only when VERCEL_ENV=production (or explicitly forced via INNGEST_ENABLE_DAILY_SNAPSHOT=true)",
    });
  });

  it("disables daily snapshot rebuild when VERCEL_ENV is missing", () => {
    expect(
      evaluateDailySnapshotRebuildGate({
        vercelEnv: undefined,
      })
    ).toEqual({
      enabled: false,
      reason:
        "daily snapshot rebuild is enabled only when VERCEL_ENV=production (or explicitly forced via INNGEST_ENABLE_DAILY_SNAPSHOT=true)",
    });
  });

  it("enables daily snapshot rebuild when explicitly forced", () => {
    expect(
      evaluateDailySnapshotRebuildGate({
        vercelEnv: "preview",
        forceEnableDailySnapshot: "true",
      })
    ).toEqual({
      enabled: true,
      reason: "forced via INNGEST_ENABLE_DAILY_SNAPSHOT=true",
    });
  });

  it("prefers the force reason when explicitly forced in production", () => {
    expect(
      evaluateDailySnapshotRebuildGate({
        vercelEnv: "production",
        forceEnableDailySnapshot: "true",
      })
    ).toEqual({
      enabled: true,
      reason: "forced via INNGEST_ENABLE_DAILY_SNAPSHOT=true",
    });
  });

  it("does not force daily snapshot rebuild for uppercase true", () => {
    expect(
      evaluateDailySnapshotRebuildGate({
        vercelEnv: "preview",
        forceEnableDailySnapshot: "TRUE",
      })
    ).toEqual({
      enabled: false,
      reason:
        "daily snapshot rebuild is enabled only when VERCEL_ENV=production (or explicitly forced via INNGEST_ENABLE_DAILY_SNAPSHOT=true)",
    });
  });
});
