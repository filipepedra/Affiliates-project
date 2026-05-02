import {
  evaluateProductionCronGate,
  type ProductionCronGateResult,
} from "./production-cron-gate";

interface DailySyncGateOptions {
  vercelEnv?: string;
  forceEnableDailySync?: string;
}

export function evaluateDailyOpenFinanceSyncGate(
  options: DailySyncGateOptions
): ProductionCronGateResult {
  const { vercelEnv, forceEnableDailySync } = options;

  return evaluateProductionCronGate({
    vercelEnv,
    forceFlag: forceEnableDailySync,
    forceEnvVarName: "INNGEST_ENABLE_DAILY_SYNC",
    disabledReason:
      "daily scheduler is enabled only when VERCEL_ENV=production (or explicitly forced via INNGEST_ENABLE_DAILY_SYNC=true)",
  });
}
