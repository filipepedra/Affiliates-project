import {
  evaluateProductionCronGate,
  type ProductionCronGateResult,
} from "./production-cron-gate";

interface DailySnapshotGateOptions {
  vercelEnv?: string;
  forceEnableDailySnapshot?: string;
}

export function evaluateDailySnapshotRebuildGate(
  options: DailySnapshotGateOptions
): ProductionCronGateResult {
  const { vercelEnv, forceEnableDailySnapshot } = options;

  return evaluateProductionCronGate({
    vercelEnv,
    forceFlag: forceEnableDailySnapshot,
    forceEnvVarName: "INNGEST_ENABLE_DAILY_SNAPSHOT",
    disabledReason:
      "daily snapshot rebuild is enabled only when VERCEL_ENV=production (or explicitly forced via INNGEST_ENABLE_DAILY_SNAPSHOT=true)",
  });
}
