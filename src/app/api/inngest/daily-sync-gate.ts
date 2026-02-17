interface DailySyncGateOptions {
  vercelEnv?: string;
  forceEnableDailySync?: string;
}

export function evaluateDailyOpenFinanceSyncGate(
  options: DailySyncGateOptions
) {
  const { vercelEnv, forceEnableDailySync } = options;

  if (forceEnableDailySync === "true") {
    return {
      enabled: true,
      reason: "forced via INNGEST_ENABLE_DAILY_SYNC=true",
    };
  }

  if (vercelEnv === "production") {
    return {
      enabled: true,
      reason: "VERCEL_ENV=production",
    };
  }

  return {
    enabled: false,
    reason:
      "daily scheduler is enabled only when VERCEL_ENV=production (or explicitly forced via INNGEST_ENABLE_DAILY_SYNC=true)",
  };
}
