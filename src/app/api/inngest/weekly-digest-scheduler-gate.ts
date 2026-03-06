interface WeeklyDigestSchedulerGateOptions {
  disableWeeklyDigest?: string;
}

export function evaluateWeeklyDigestSchedulerGate(
  options: WeeklyDigestSchedulerGateOptions
) {
  const { disableWeeklyDigest } = options;

  if (disableWeeklyDigest === "true") {
    return {
      enabled: false,
      reason: "disabled via INNGEST_DISABLE_WEEKLY_DIGEST=true",
    };
  }

  return {
    enabled: true,
    reason: "enabled by default",
  };
}
