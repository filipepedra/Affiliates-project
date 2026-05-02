interface DailySnapshotGateOptions {
  vercelEnv?: string;
  forceEnableDailySnapshot?: string;
}

export function evaluateDailySnapshotRebuildGate(
  options: DailySnapshotGateOptions
) {
  const { vercelEnv, forceEnableDailySnapshot } = options;

  if (forceEnableDailySnapshot === "true") {
    return {
      enabled: true,
      reason: "forced via INNGEST_ENABLE_DAILY_SNAPSHOT=true",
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
      "daily snapshot rebuild is enabled only when VERCEL_ENV=production (or explicitly forced via INNGEST_ENABLE_DAILY_SNAPSHOT=true)",
  };
}
