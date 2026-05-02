export type ProductionCronGateResult = {
  enabled: boolean;
  reason: string;
};

interface ProductionCronGateOptions {
  vercelEnv?: string;
  forceFlag?: string;
  forceEnvVarName: string;
  disabledReason: string;
}

export function evaluateProductionCronGate(
  options: ProductionCronGateOptions
): ProductionCronGateResult {
  const { vercelEnv, forceFlag, forceEnvVarName, disabledReason } = options;

  if (forceFlag === "true") {
    return {
      enabled: true,
      reason: `forced via ${forceEnvVarName}=true`,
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
    reason: disabledReason,
  };
}
