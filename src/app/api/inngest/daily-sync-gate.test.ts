import { evaluateDailyOpenFinanceSyncGate } from "./daily-sync-gate";

describe("evaluateDailyOpenFinanceSyncGate", () => {
  it("enables daily sync for Vercel production", () => {
    expect(
      evaluateDailyOpenFinanceSyncGate({
        vercelEnv: "production",
      })
    ).toEqual({
      enabled: true,
      reason: "VERCEL_ENV=production",
    });
  });

  it("disables daily sync for local production build by default", () => {
    expect(
      evaluateDailyOpenFinanceSyncGate({
        vercelEnv: undefined,
      })
    ).toEqual({
      enabled: false,
      reason:
        "daily scheduler is enabled only when VERCEL_ENV=production (or explicitly forced via INNGEST_ENABLE_DAILY_SYNC=true)",
    });
  });

  it("enables daily sync when explicitly forced", () => {
    expect(
      evaluateDailyOpenFinanceSyncGate({
        vercelEnv: "preview",
        forceEnableDailySync: "true",
      })
    ).toEqual({
      enabled: true,
      reason: "forced via INNGEST_ENABLE_DAILY_SYNC=true",
    });
  });
});
