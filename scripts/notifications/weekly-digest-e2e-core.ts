import { createHash } from "crypto";

export type ExecutionTarget = "local" | "production" | "both";
export type WeeklyDigestMode = "dry_run" | "live";

export type MetaRuntimeConfig = {
  metaApiVersion: string;
  metaPhoneNumberId: string;
  metaAccessToken: string;
  templateName: string;
};

export type ExecuteWeeklyDigestCliArgs = {
  email: string;
  weekRef?: string;
  target: ExecutionTarget;
  prodProvider: "vercel";
  meta: MetaRuntimeConfig;
  productionBaseUrl?: string;
  productionAdminBearerToken?: string;
  productionAdminCookie?: string;
  productionUserId?: string;
};

export type WeekPeriod = {
  weekRef: string;
  startAt: string;
  endAt: string;
};

export type EligibilityResult = {
  userId: string;
  eligible: boolean;
  reasonCodes: string[];
  whatsappOptIn: boolean | null;
  phoneStatus: "resolved" | "unresolved" | "invalid";
};

export type RuntimeEvidence = {
  runtimeOutcome: "skipped" | "queued" | "sent" | "failed";
  reasonCodes: string[];
  notificationRunId: string | null;
  notificationDeliveryId: string | null;
  providerMessageId: string | null;
};

export type PersistenceVerification = {
  runExists: boolean;
  deliveryExists: boolean;
};

export type ProductionReadbackVerification = {
  found: boolean;
  deliveryStatus: "PENDING" | "QUEUED" | "SENT" | "FAILED" | "SKIPPED" | null;
  providerMessageId: string | null;
};

export type ExecutionReport = {
  request: {
    email: string;
    target: ExecutionTarget;
    weekRef: string;
    prodProvider: "vercel";
  };
  preflight: {
    status: "passed";
    metaConfig: {
      metaApiVersion: string;
      metaPhoneNumberId: string;
      templateName: string;
      accessTokenMasked: string;
      accessTokenRef: string;
    };
  };
  eligibility: {
    status: "passed";
    userRef: string;
    whatsappOptIn: boolean | null;
    phoneStatus: EligibilityResult["phoneStatus"];
    reasonCodes: string[];
  };
  local?: {
    dryRun: RuntimeEvidence;
    live: RuntimeEvidence;
    verification: PersistenceVerification;
  };
  production?: {
    envConfig: {
      provider: "vercel";
      updatedKeys: string[];
    };
    dryRun: RuntimeEvidence;
    live: RuntimeEvidence;
    verification: ProductionReadbackVerification;
  };
};

export class WeeklyDigestE2EError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "WeeklyDigestE2EError";
    this.code = code;
  }
}

export type WeeklyDigestE2EDeps = {
  resolveWeekPeriod: (weekRef?: string) => WeekPeriod;
  checkEligibilityByEmail: (email: string) => Promise<EligibilityResult>;
  executeLocalMode: (params: {
    userId: string;
    period: WeekPeriod;
    mode: WeeklyDigestMode;
  }) => Promise<RuntimeEvidence>;
  verifyLocalPersistence: (params: {
    runId: string;
    deliveryId: string | null;
  }) => Promise<PersistenceVerification>;
  upsertProductionEnv: (meta: MetaRuntimeConfig) => Promise<{
    provider: "vercel";
    updatedKeys: string[];
  }>;
  resolveProductionUserId: (params: {
    email: string;
    localUserId: string;
    explicitProductionUserId?: string;
  }) => Promise<string>;
  executeProductionMode: (params: {
    userId: string;
    weekRef: string;
    mode: WeeklyDigestMode;
    baseUrl: string;
    adminBearerToken?: string;
    adminCookie?: string;
  }) => Promise<RuntimeEvidence>;
  verifyProductionReadback: (params: {
    weekRef: string;
    runId: string;
    baseUrl: string;
    adminBearerToken?: string;
    adminCookie?: string;
  }) => Promise<ProductionReadbackVerification>;
  logInfo: (event: string, context?: Record<string, unknown>) => void;
  captureException: (error: unknown, context: Record<string, unknown>) => void;
};

const META_API_VERSION_REGEX = /^v\d+\.\d+$/;
const PHONE_NUMBER_ID_REGEX = /^\d{6,}$/;
const TEMPLATE_NAME_REGEX = /^[A-Za-z0-9_]+$/;

const DEDUPE_LIVE_REASON_CODES = new Set([
  "DELIVERY_ALREADY_EXISTS_FOR_PERIOD",
  "EQUIVALENT_DELIVERY_ALREADY_SENT_IN_WINDOW",
]);

function parseFlagArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) {
      throw new WeeklyDigestE2EError(
        "INVALID_ARG_TOKEN",
        `Unexpected positional argument: ${token}`
      );
    }

    const key = token.slice(2);
    if (!key) {
      throw new WeeklyDigestE2EError("INVALID_ARG_TOKEN", "Empty flag name");
    }

    const value = argv[i + 1];
    if (!value || value.startsWith("--")) {
      throw new WeeklyDigestE2EError(
        "INVALID_ARG_TOKEN",
        `Missing value for --${key}`
      );
    }

    out[key] = value;
    i += 1;
  }

  return out;
}

function normalizeTarget(raw: string | undefined): ExecutionTarget {
  if (!raw || raw === "both") {
    return "both";
  }

  if (raw === "local" || raw === "production") {
    return raw;
  }

  throw new WeeklyDigestE2EError(
    "INVALID_TARGET",
    "--target must be local, production, or both"
  );
}

function normalizeProvider(raw: string | undefined): "vercel" {
  if (!raw || raw === "vercel") {
    return "vercel";
  }

  throw new WeeklyDigestE2EError(
    "INVALID_PROD_PROVIDER",
    "--prod-provider must be vercel"
  );
}

function requireNonEmpty(value: string | undefined, flagName: string): string {
  if (!value || value.trim().length === 0) {
    throw new WeeklyDigestE2EError(
      "MISSING_REQUIRED_ARG",
      `Missing required flag --${flagName}`
    );
  }

  return value.trim();
}

export function parseExecuteWeeklyDigestCliArgs(
  argv: string[],
  env: NodeJS.ProcessEnv
): ExecuteWeeklyDigestCliArgs {
  const raw = parseFlagArgs(argv);

  const email = requireNonEmpty(raw.email, "email").toLowerCase();

  const args: ExecuteWeeklyDigestCliArgs = {
    email,
    weekRef: raw["week-ref"]?.trim(),
    target: normalizeTarget(raw.target),
    prodProvider: normalizeProvider(raw["prod-provider"]),
    meta: {
      metaApiVersion: requireNonEmpty(
        raw["meta-api-version"] ?? env.WHATSAPP_META_API_VERSION,
        "meta-api-version"
      ),
      metaPhoneNumberId: requireNonEmpty(
        raw["meta-phone-number-id"] ?? env.WHATSAPP_META_PHONE_NUMBER_ID,
        "meta-phone-number-id"
      ),
      metaAccessToken: requireNonEmpty(
        raw["meta-access-token"] ?? env.WHATSAPP_META_ACCESS_TOKEN,
        "meta-access-token"
      ),
      templateName: requireNonEmpty(
        raw["template-name"] ?? env.WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME,
        "template-name"
      ),
    },
    productionBaseUrl:
      raw["production-base-url"]?.trim() ||
      env.WEEKLY_DIGEST_PRODUCTION_BASE_URL ||
      undefined,
    productionAdminBearerToken:
      raw["production-admin-bearer-token"]?.trim() ||
      env.WEEKLY_DIGEST_PROD_ADMIN_BEARER_TOKEN ||
      undefined,
    productionAdminCookie:
      raw["production-admin-cookie"]?.trim() ||
      env.WEEKLY_DIGEST_PROD_ADMIN_COOKIE ||
      undefined,
    productionUserId:
      raw["production-user-id"]?.trim() ||
      env.WEEKLY_DIGEST_PRODUCTION_USER_ID ||
      undefined,
  };

  return args;
}

export function validateMetaRuntimeConfig(config: MetaRuntimeConfig): string[] {
  const issues: string[] = [];

  if (!META_API_VERSION_REGEX.test(config.metaApiVersion)) {
    issues.push("meta-api-version must match vNN.N");
  }

  if (!PHONE_NUMBER_ID_REGEX.test(config.metaPhoneNumberId)) {
    issues.push("meta-phone-number-id must be numeric");
  }

  if (/\s/.test(config.metaAccessToken) || config.metaAccessToken.length < 20) {
    issues.push("meta-access-token is invalid");
  }

  if (!TEMPLATE_NAME_REGEX.test(config.templateName)) {
    issues.push(
      "template-name must contain only letters, numbers, and underscore"
    );
  }

  return issues;
}

export function maskSecret(secret: string): string {
  if (secret.length <= 8) {
    return "***";
  }

  return `${secret.slice(0, 4)}***${secret.slice(-4)}`;
}

export function buildSecretRef(secret: string): string {
  return createHash("sha256").update(secret).digest("hex").slice(0, 16);
}

function buildUserRef(userId: string): string {
  return createHash("sha256").update(userId).digest("hex").slice(0, 16);
}

function isDedupeLiveBlocked(evidence: RuntimeEvidence): boolean {
  if (evidence.runtimeOutcome !== "skipped") {
    return false;
  }

  return evidence.reasonCodes.some(code => DEDUPE_LIVE_REASON_CODES.has(code));
}

function assertDryRunAccepted(
  evidence: RuntimeEvidence,
  channel: "local" | "production"
) {
  if (evidence.runtimeOutcome === "failed") {
    throw new WeeklyDigestE2EError(
      `${channel.toUpperCase()}_DRY_RUN_FAILED`,
      `${channel} dry_run returned failed outcome`
    );
  }
}

function assertLiveAccepted(
  evidence: RuntimeEvidence,
  channel: "local" | "production"
) {
  if (evidence.runtimeOutcome === "failed") {
    throw new WeeklyDigestE2EError(
      `${channel.toUpperCase()}_LIVE_FAILED`,
      `${channel} live returned failed outcome`
    );
  }

  if (isDedupeLiveBlocked(evidence)) {
    throw new WeeklyDigestE2EError(
      "DEDUPE_LIVE_BLOCKED",
      `${channel} live execution was dedupe-blocked for this weekRef`
    );
  }

  if (
    (evidence.runtimeOutcome === "queued" ||
      evidence.runtimeOutcome === "sent") &&
    !evidence.providerMessageId
  ) {
    throw new WeeklyDigestE2EError(
      "LIVE_PROVIDER_MESSAGE_ID_MISSING",
      `${channel} live accepted delivery without providerMessageId`
    );
  }
}

function requireProductionContext(args: ExecuteWeeklyDigestCliArgs): {
  baseUrl: string;
  adminBearerToken?: string;
  adminCookie?: string;
} {
  const baseUrl = args.productionBaseUrl;
  if (!baseUrl) {
    throw new WeeklyDigestE2EError(
      "MISSING_PRODUCTION_BASE_URL",
      "Missing production base URL. Use --production-base-url or WEEKLY_DIGEST_PRODUCTION_BASE_URL"
    );
  }

  if (!args.productionAdminBearerToken && !args.productionAdminCookie) {
    throw new WeeklyDigestE2EError(
      "MISSING_PRODUCTION_AUTH",
      "Missing production auth. Provide --production-admin-bearer-token, --production-admin-cookie, or corresponding env vars"
    );
  }

  return {
    baseUrl,
    adminBearerToken: args.productionAdminBearerToken,
    adminCookie: args.productionAdminCookie,
  };
}

export async function executeWeeklyDigestE2E(
  args: ExecuteWeeklyDigestCliArgs,
  deps: WeeklyDigestE2EDeps
): Promise<ExecutionReport> {
  const preflightIssues = validateMetaRuntimeConfig(args.meta);
  if (preflightIssues.length > 0) {
    throw new WeeklyDigestE2EError(
      "PREFLIGHT_CONFIG_INVALID",
      preflightIssues.join("; ")
    );
  }

  const period = deps.resolveWeekPeriod(args.weekRef);

  const preflight = {
    status: "passed" as const,
    metaConfig: {
      metaApiVersion: args.meta.metaApiVersion,
      metaPhoneNumberId: args.meta.metaPhoneNumberId,
      templateName: args.meta.templateName,
      accessTokenMasked: maskSecret(args.meta.metaAccessToken),
      accessTokenRef: buildSecretRef(args.meta.metaAccessToken),
    },
  };

  deps.logInfo("preflight_passed", {
    target: args.target,
    weekRef: period.weekRef,
    metaApiVersion: args.meta.metaApiVersion,
    metaPhoneNumberId: args.meta.metaPhoneNumberId,
    templateName: args.meta.templateName,
    accessTokenRef: preflight.metaConfig.accessTokenRef,
  });

  let eligibility: EligibilityResult;
  try {
    eligibility = await deps.checkEligibilityByEmail(args.email);
  } catch (error) {
    deps.captureException(error, {
      component: "control-plane",
      stage: "preflight",
      target: args.target,
      weekRef: period.weekRef,
      emailRef: buildSecretRef(args.email),
    });
    throw error;
  }

  if (!eligibility.eligible) {
    throw new WeeklyDigestE2EError(
      "USER_NOT_ELIGIBLE",
      `User is not eligible: ${eligibility.reasonCodes.join(",") || "unknown"}`
    );
  }

  deps.logInfo("eligibility_passed", {
    userRef: buildUserRef(eligibility.userId),
    whatsappOptIn: eligibility.whatsappOptIn,
    phoneStatus: eligibility.phoneStatus,
    reasonCodes: eligibility.reasonCodes,
  });

  const report: ExecutionReport = {
    request: {
      email: args.email,
      target: args.target,
      weekRef: period.weekRef,
      prodProvider: args.prodProvider,
    },
    preflight,
    eligibility: {
      status: "passed",
      userRef: buildUserRef(eligibility.userId),
      whatsappOptIn: eligibility.whatsappOptIn,
      phoneStatus: eligibility.phoneStatus,
      reasonCodes: eligibility.reasonCodes,
    },
  };

  if (args.target === "local" || args.target === "both") {
    const dryRun = await deps.executeLocalMode({
      userId: eligibility.userId,
      period,
      mode: "dry_run",
    });
    assertDryRunAccepted(dryRun, "local");
    deps.logInfo("dry_run_completed", {
      channel: "local",
      runtimeOutcome: dryRun.runtimeOutcome,
      reasonCodes: dryRun.reasonCodes,
      notificationRunId: dryRun.notificationRunId,
      notificationDeliveryId: dryRun.notificationDeliveryId,
    });

    const live = await deps.executeLocalMode({
      userId: eligibility.userId,
      period,
      mode: "live",
    });
    assertLiveAccepted(live, "local");
    deps.logInfo("live_completed", {
      channel: "local",
      runtimeOutcome: live.runtimeOutcome,
      reasonCodes: live.reasonCodes,
      notificationRunId: live.notificationRunId,
      notificationDeliveryId: live.notificationDeliveryId,
      hasProviderMessageId: Boolean(live.providerMessageId),
    });

    const verification = await deps.verifyLocalPersistence({
      runId: live.notificationRunId ?? dryRun.notificationRunId ?? "",
      deliveryId: live.notificationDeliveryId,
    });

    if (!verification.runExists || !verification.deliveryExists) {
      throw new WeeklyDigestE2EError(
        "LOCAL_PERSISTENCE_VERIFICATION_FAILED",
        "Local persistence verification failed (missing NotificationRun or NotificationDelivery)"
      );
    }

    deps.logInfo("verification_passed", {
      channel: "local",
      runExists: verification.runExists,
      deliveryExists: verification.deliveryExists,
    });

    report.local = {
      dryRun,
      live,
      verification,
    };
  }

  if (args.target === "production" || args.target === "both") {
    if (args.target === "both" && !report.local) {
      throw new WeeklyDigestE2EError(
        "LOCAL_REQUIRED_BEFORE_PRODUCTION",
        "Local execution must pass before production execution"
      );
    }

    const productionContext = requireProductionContext(args);

    let envConfig: {
      provider: "vercel";
      updatedKeys: string[];
    };

    try {
      envConfig = await deps.upsertProductionEnv(args.meta);
    } catch (error) {
      deps.captureException(error, {
        component: "control-plane",
        stage: "preflight",
        target: "production",
        weekRef: period.weekRef,
      });
      throw new WeeklyDigestE2EError(
        "PRODUCTION_ENV_UPSERT_FAILED",
        error instanceof Error
          ? error.message
          : "Failed to upsert production env vars"
      );
    }

    const productionUserId = await deps.resolveProductionUserId({
      email: args.email,
      localUserId: eligibility.userId,
      explicitProductionUserId: args.productionUserId,
    });

    const dryRun = await deps.executeProductionMode({
      userId: productionUserId,
      weekRef: period.weekRef,
      mode: "dry_run",
      baseUrl: productionContext.baseUrl,
      adminBearerToken: productionContext.adminBearerToken,
      adminCookie: productionContext.adminCookie,
    });
    assertDryRunAccepted(dryRun, "production");
    deps.logInfo("dry_run_completed", {
      channel: "production",
      runtimeOutcome: dryRun.runtimeOutcome,
      reasonCodes: dryRun.reasonCodes,
      notificationRunId: dryRun.notificationRunId,
      notificationDeliveryId: dryRun.notificationDeliveryId,
    });

    const live = await deps.executeProductionMode({
      userId: productionUserId,
      weekRef: period.weekRef,
      mode: "live",
      baseUrl: productionContext.baseUrl,
      adminBearerToken: productionContext.adminBearerToken,
      adminCookie: productionContext.adminCookie,
    });
    assertLiveAccepted(live, "production");
    deps.logInfo("live_completed", {
      channel: "production",
      runtimeOutcome: live.runtimeOutcome,
      reasonCodes: live.reasonCodes,
      notificationRunId: live.notificationRunId,
      notificationDeliveryId: live.notificationDeliveryId,
      hasProviderMessageId: Boolean(live.providerMessageId),
    });

    if (!live.notificationRunId) {
      throw new WeeklyDigestE2EError(
        "PRODUCTION_MISSING_RUN_ID",
        "Production live response did not include notificationRunId"
      );
    }

    const verification = await deps.verifyProductionReadback({
      weekRef: period.weekRef,
      runId: live.notificationRunId,
      baseUrl: productionContext.baseUrl,
      adminBearerToken: productionContext.adminBearerToken,
      adminCookie: productionContext.adminCookie,
    });

    if (
      !verification.found ||
      (verification.deliveryStatus !== "QUEUED" &&
        verification.deliveryStatus !== "SENT") ||
      !verification.providerMessageId
    ) {
      throw new WeeklyDigestE2EError(
        "PRODUCTION_VERIFICATION_FAILED",
        "Production readback verification failed (status must be QUEUED|SENT with providerMessageId)"
      );
    }

    deps.logInfo("verification_passed", {
      channel: "production",
      found: verification.found,
      deliveryStatus: verification.deliveryStatus,
      hasProviderMessageId: Boolean(verification.providerMessageId),
    });

    report.production = {
      envConfig,
      dryRun,
      live,
      verification,
    };
  }

  return report;
}

export function buildUsageMessage(): string {
  return [
    "Usage:",
    "npm run notifications:execute-weekly-digest-e2e -- \\",
    "  --email <email> \\",
    "  --target local|production|both \\",
    "  --meta-api-version <vNN.N> \\",
    "  --meta-phone-number-id <id> \\",
    "  --meta-access-token <token> \\",
    "  --template-name <name> [--week-ref YYYY-MM-DD]",
    "",
    "Optional production flags:",
    "--production-base-url <https://app.example.com>",
    "--production-admin-bearer-token <token>",
    "--production-admin-cookie <cookie>",
    "--production-user-id <id>",
    "--prod-provider vercel",
    "",
    "The 4 Meta flags can also be provided via env vars:",
    "WHATSAPP_META_API_VERSION, WHATSAPP_META_PHONE_NUMBER_ID,",
    "WHATSAPP_META_ACCESS_TOKEN, WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME",
  ].join("\n");
}
