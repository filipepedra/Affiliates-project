#!/usr/bin/env tsx

// Must load env first.
import "../load-env";

import { randomUUID } from "crypto";
import { spawnSync } from "child_process";
import { Prisma, NotificationContactSource } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import { prisma } from "@/lib/prisma";
import { clerkPhoneSource } from "@/lib/notifications/adapters/clerk/clerk-phone-source";
import { runWeeklyDigestManualTrigger } from "@/lib/notifications/control-plane/weekly-digest-manual-trigger";
import { hashNotificationRef } from "@/lib/notifications/observability";
import { resolveUserPhone } from "@/lib/notifications/phone-resolver";
import {
  getLastCompleteWeeklyPeriod,
  getWeeklyPeriodFromWeekRef,
  type WeeklySnapshotPeriod,
} from "@/lib/notifications/weekly-snapshot";
import {
  WeeklyDigestE2EError,
  buildUsageMessage,
  executeWeeklyDigestE2E,
  parseExecuteWeeklyDigestCliArgs,
  type MetaRuntimeConfig,
  type RuntimeEvidence,
  type WeekPeriod,
  type WeeklyDigestMode,
} from "./weekly-digest-e2e-core";

const FEATURE_TAG = "notifications-weekly-digest";
const DEFAULT_COMPONENT = "control-plane";
const REQUIRED_META_ENV_KEYS = [
  "WHATSAPP_META_API_VERSION",
  "WHATSAPP_META_PHONE_NUMBER_ID",
  "WHATSAPP_META_ACCESS_TOKEN",
  "WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME",
] as const;

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === "string") {
    return error;
  }

  return "Unknown error";
}

function resolvePersistedFallbackPhone(user: {
  phone: string | null;
  phoneSource: NotificationContactSource | null;
}): string | null {
  return user.phoneSource === NotificationContactSource.USER_INPUT
    ? user.phone
    : null;
}

function buildRuntimePeriodKey(params: {
  mode: WeeklyDigestMode;
  canonicalPeriodKey: string;
  runId: string;
}): string {
  if (params.mode === "live") {
    return params.canonicalPeriodKey;
  }

  return `${params.canonicalPeriodKey}:dryrun:${params.runId}`;
}

function normalizeRuntimeEvidence(result: {
  outcome: "skipped" | "queued" | "sent" | "failed";
  skipReasonCodes: string[];
  run: { id: string };
  delivery: { id: string; providerMessageId: string | null } | null;
}): RuntimeEvidence {
  return {
    runtimeOutcome: result.outcome,
    reasonCodes: Array.from(new Set(result.skipReasonCodes.filter(Boolean))),
    notificationRunId: result.run?.id ?? null,
    notificationDeliveryId: result.delivery?.id ?? null,
    providerMessageId: result.delivery?.providerMessageId ?? null,
  };
}

type VercelCommandResult = {
  status: number;
  stdout: string;
  stderr: string;
};

type VercelCommandInvocation = {
  command: string;
  prefixArgs: string[];
};

function sanitizeCommandOutput(output: string, token: string): string {
  if (!output) {
    return "";
  }

  return output.replaceAll(token, "[REDACTED]");
}

let cachedVercelInvocation: VercelCommandInvocation | null = null;

function resolveVercelInvocation(): VercelCommandInvocation {
  if (cachedVercelInvocation) {
    return cachedVercelInvocation;
  }

  const vercelCheck = spawnSync("vercel", ["--version"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

  if (
    vercelCheck.status === 0 &&
    !vercelCheck.error &&
    !/command not found/i.test(vercelCheck.stderr ?? "")
  ) {
    cachedVercelInvocation = {
      command: "vercel",
      prefixArgs: [],
    };
    return cachedVercelInvocation;
  }

  cachedVercelInvocation = {
    command: "npx",
    prefixArgs: ["--yes", "vercel"],
  };
  return cachedVercelInvocation;
}

function runVercelCommand(
  args: string[],
  params?: {
    input?: string;
    allowFailure?: boolean;
    tokenToRedact?: string;
  }
): VercelCommandResult {
  const invocation = resolveVercelInvocation();
  const commandWithArgs = [
    invocation.command,
    ...invocation.prefixArgs,
    ...args,
  ];
  const result = spawnSync(
    invocation.command,
    [...invocation.prefixArgs, ...args],
    {
      input: params?.input,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
    }
  );

  const stdout = params?.tokenToRedact
    ? sanitizeCommandOutput(result.stdout ?? "", params.tokenToRedact)
    : (result.stdout ?? "");
  const stderr = params?.tokenToRedact
    ? sanitizeCommandOutput(result.stderr ?? "", params.tokenToRedact)
    : (result.stderr ?? "");

  const status = typeof result.status === "number" ? result.status : 1;

  if (status !== 0 && !params?.allowFailure) {
    const combined = `${stdout}\n${stderr}`.trim();
    const commandForError = params?.tokenToRedact
      ? sanitizeCommandOutput(commandWithArgs.join(" "), params.tokenToRedact)
      : commandWithArgs.join(" ");

    if (
      /log in|login|No existing credentials|not authenticated|Please login/i.test(
        combined
      )
    ) {
      throw new Error(
        "Vercel authentication is missing. Run `vercel login` and retry."
      );
    }

    if (
      /link|not linked|Project not found|No project settings/i.test(combined)
    ) {
      throw new Error(
        "Vercel project context is missing. Run `vercel link` in this repository and retry."
      );
    }

    throw new Error(
      `Vercel command failed: ${commandForError} (${combined || "no output"})`
    );
  }

  return {
    status,
    stdout,
    stderr,
  };
}

async function upsertProductionEnv(meta: MetaRuntimeConfig): Promise<{
  provider: "vercel";
  updatedKeys: string[];
}> {
  runVercelCommand(["whoami"]);
  runVercelCommand(["env", "ls", "production"]);

  const envEntries: Array<{ key: string; value: string }> = [
    {
      key: "WHATSAPP_META_API_VERSION",
      value: meta.metaApiVersion,
    },
    {
      key: "WHATSAPP_META_PHONE_NUMBER_ID",
      value: meta.metaPhoneNumberId,
    },
    {
      key: "WHATSAPP_META_ACCESS_TOKEN",
      value: meta.metaAccessToken,
    },
    {
      key: "WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME",
      value: meta.templateName,
    },
  ];

  for (const entry of envEntries) {
    const removeResult = runVercelCommand(
      ["env", "rm", entry.key, "production", "--yes"],
      {
        allowFailure: true,
        tokenToRedact: meta.metaAccessToken,
      }
    );

    const removeOutput = `${removeResult.stdout}\n${removeResult.stderr}`;
    const missingExistingValue =
      removeResult.status !== 0 &&
      /does not exist|could not find|not found/i.test(removeOutput);

    if (removeResult.status !== 0 && !missingExistingValue) {
      throw new Error(
        `Failed to remove production env ${entry.key}: ${removeOutput.trim()}`
      );
    }

    runVercelCommand(["env", "add", entry.key, "production"], {
      input: `${entry.value}\n`,
      tokenToRedact: meta.metaAccessToken,
    });
  }

  return {
    provider: "vercel",
    updatedKeys: [...REQUIRED_META_ENV_KEYS],
  };
}

function buildRequestHeaders(params: {
  adminBearerToken?: string;
  adminCookie?: string;
}): Record<string, string> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };

  if (params.adminBearerToken) {
    headers.authorization = `Bearer ${params.adminBearerToken}`;
  }

  if (params.adminCookie) {
    headers.cookie = params.adminCookie;
  }

  return headers;
}

async function executeProductionMode(params: {
  userId: string;
  weekRef: string;
  mode: WeeklyDigestMode;
  baseUrl: string;
  adminBearerToken?: string;
  adminCookie?: string;
}): Promise<RuntimeEvidence> {
  const endpoint = `${params.baseUrl.replace(/\/$/, "")}/api/admin/notifications/weekly-digest/trigger`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: buildRequestHeaders(params),
    body: JSON.stringify({
      userId: params.userId,
      mode: params.mode,
      weekRef: params.weekRef,
      maxNotifications: 1,
    }),
  });

  let payload: unknown = null;

  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    throw new Error(
      `Production trigger failed with HTTP ${response.status} (${JSON.stringify(
        payload
      )})`
    );
  }

  const runtimeOutcome =
    typeof (payload as { runtimeOutcome?: unknown })?.runtimeOutcome ===
    "string"
      ? ((payload as { runtimeOutcome: RuntimeEvidence["runtimeOutcome"] })
          .runtimeOutcome as RuntimeEvidence["runtimeOutcome"])
      : "failed";

  const reasonCodes = Array.isArray(
    (payload as { reasonCodes?: unknown })?.reasonCodes
  )
    ? ((payload as { reasonCodes: unknown[] }).reasonCodes.filter(
        value => typeof value === "string"
      ) as string[])
    : [];

  const run = (payload as { run?: { id?: string | null } })?.run;
  const delivery = (
    payload as {
      delivery?: { id?: string | null; providerMessageId?: string | null };
    }
  )?.delivery;

  return {
    runtimeOutcome,
    reasonCodes,
    notificationRunId: run?.id ?? null,
    notificationDeliveryId: delivery?.id ?? null,
    providerMessageId: delivery?.providerMessageId ?? null,
  };
}

async function verifyProductionReadback(params: {
  weekRef: string;
  runId: string;
  baseUrl: string;
  adminBearerToken?: string;
  adminCookie?: string;
}) {
  const url = new URL(
    `${params.baseUrl.replace(/\/$/, "")}/api/admin/notifications/weekly-digest/trigger`
  );
  url.searchParams.set("periodKey", params.weekRef);
  url.searchParams.append("outcome", "queued");
  url.searchParams.append("outcome", "sent");
  url.searchParams.set("limit", "200");
  url.searchParams.set("offset", "0");

  const response = await fetch(url, {
    method: "GET",
    headers: buildRequestHeaders(params),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(
      `Production monitoring readback failed with HTTP ${response.status} (${text.slice(
        0,
        300
      )})`
    );
  }

  let payload: {
    success?: boolean;
    data?: Array<{
      run?: { id?: string };
      deliveries?: Array<{
        id?: string;
        status?: "PENDING" | "QUEUED" | "SENT" | "FAILED" | "SKIPPED";
        providerMessageId?: string | null;
      }>;
    }>;
  } | null = null;

  try {
    payload = (await response.json()) as {
      success?: boolean;
      data?: Array<{
        run?: { id?: string };
        deliveries?: Array<{
          id?: string;
          status?: "PENDING" | "QUEUED" | "SENT" | "FAILED" | "SKIPPED";
          providerMessageId?: string | null;
        }>;
      }>;
    };
  } catch {
    throw new Error(
      `Production monitoring readback returned invalid JSON (HTTP ${response.status})`
    );
  }

  const entry =
    payload.data?.find(item => item.run?.id === params.runId) ?? null;
  const delivery = entry?.deliveries?.[0] ?? null;

  return {
    found: Boolean(entry),
    deliveryStatus: delivery?.status ?? null,
    providerMessageId: delivery?.providerMessageId ?? null,
  };
}

function applyMetaConfigToCurrentProcess(meta: MetaRuntimeConfig): void {
  process.env.WHATSAPP_META_API_VERSION = meta.metaApiVersion;
  process.env.WHATSAPP_META_PHONE_NUMBER_ID = meta.metaPhoneNumberId;
  process.env.WHATSAPP_META_ACCESS_TOKEN = meta.metaAccessToken;
  process.env.WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME = meta.templateName;
}

function resolveWeekPeriod(weekRef?: string): WeekPeriod {
  const period = weekRef
    ? getWeeklyPeriodFromWeekRef(weekRef)
    : getLastCompleteWeeklyPeriod(new Date());

  return {
    weekRef: period.weekRef,
    startAt: period.startAt,
    endAt: period.endAt,
  };
}

function toWeeklySnapshotPeriod(period: WeekPeriod): WeeklySnapshotPeriod {
  return {
    kind: "calendar_week",
    weekDefinition: "monday_to_sunday",
    timezone: "America/Sao_Paulo",
    weekRef: period.weekRef,
    startAt: period.startAt,
    endAt: period.endAt,
  };
}

async function checkEligibilityByEmail(email: string) {
  const user = await prisma.user.findFirst({
    where: {
      email: {
        equals: email,
        mode: Prisma.QueryMode.insensitive,
      },
    },
    select: {
      id: true,
      clerkId: true,
      whatsappOptIn: true,
      phone: true,
      phoneSource: true,
    },
  });

  if (!user) {
    throw new WeeklyDigestE2EError(
      "USER_NOT_FOUND",
      `User not found for email ${email}`
    );
  }

  const phoneResolution = await resolveUserPhone(
    {
      userId: user.id,
      clerkUserId: user.clerkId,
      fallbackUserPhone: resolvePersistedFallbackPhone(user),
      whatsappOptIn: user.whatsappOptIn,
    },
    {
      clerkPhoneSource,
    }
  );

  const eligible =
    user.whatsappOptIn === true &&
    phoneResolution.status === "resolved" &&
    Boolean(phoneResolution.phoneE164);

  return {
    userId: user.id,
    eligible,
    reasonCodes: phoneResolution.reasons,
    whatsappOptIn: user.whatsappOptIn,
    phoneStatus: phoneResolution.status,
  };
}

async function executeLocalMode(params: {
  userId: string;
  period: WeekPeriod;
  mode: WeeklyDigestMode;
}): Promise<RuntimeEvidence> {
  const runId = randomUUID();
  const runtimePeriodKey = buildRuntimePeriodKey({
    mode: params.mode,
    canonicalPeriodKey: params.period.weekRef,
    runId,
  });

  const runtimeInput = {
    userId: params.userId,
    trigger: "manual" as const,
    dryRun: params.mode === "dry_run",
    maxNotifications: 1,
    period: toWeeklySnapshotPeriod(params.period),
    idempotency: {
      runId,
      idempotencyKey: `notif:${params.userId}:weekly_digest:${runtimePeriodKey}`,
      periodKey: runtimePeriodKey,
    },
  };

  const runtimeResult = await runWeeklyDigestManualTrigger({
    mode: params.mode,
    input: runtimeInput,
  });

  return normalizeRuntimeEvidence(runtimeResult);
}

async function verifyLocalPersistence(params: {
  runId: string;
  deliveryId: string | null;
}) {
  if (!params.runId) {
    return {
      runExists: false,
      deliveryExists: false,
    };
  }

  const run = await prisma.notificationRun.findUnique({
    where: {
      id: params.runId,
    },
    select: {
      id: true,
    },
  });

  const delivery = params.deliveryId
    ? await prisma.notificationDelivery.findUnique({
        where: {
          id: params.deliveryId,
        },
        select: {
          id: true,
        },
      })
    : null;

  return {
    runExists: Boolean(run),
    deliveryExists: Boolean(delivery),
  };
}

async function resolveProductionUserId(params: {
  email: string;
  localUserId: string;
  explicitProductionUserId?: string;
}) {
  if (params.explicitProductionUserId) {
    return params.explicitProductionUserId;
  }

  console.warn("weekly_digest_e2e_production_user_id_assumption", {
    emailRef: hashNotificationRef(params.email),
    assumedUserRef: hashNotificationRef(params.localUserId),
  });

  return params.localUserId;
}

function logInfo(event: string, context?: Record<string, unknown>): void {
  console.info("weekly_digest_e2e", {
    event,
    ...(context ?? {}),
  });
}

function captureException(
  error: unknown,
  context: Record<string, unknown>
): void {
  const component =
    typeof context.component === "string"
      ? context.component
      : DEFAULT_COMPONENT;
  const stage = typeof context.stage === "string" ? context.stage : "unknown";

  Sentry.captureException(error, {
    tags: {
      feature: FEATURE_TAG,
      component,
      stage,
    },
    extra: {
      ...context,
      errorMessage: getErrorMessage(error),
    },
  });
}

function shouldCaptureOutputError(error: unknown): boolean {
  return !(error instanceof WeeklyDigestE2EError);
}

async function main() {
  const args = parseExecuteWeeklyDigestCliArgs(
    process.argv.slice(2),
    process.env
  );

  applyMetaConfigToCurrentProcess(args.meta);

  const report = await executeWeeklyDigestE2E(args, {
    resolveWeekPeriod,
    checkEligibilityByEmail,
    executeLocalMode,
    verifyLocalPersistence,
    upsertProductionEnv,
    resolveProductionUserId,
    executeProductionMode,
    verifyProductionReadback,
    logInfo,
    captureException,
  });

  console.log(JSON.stringify(report, null, 2));
}

if (require.main === module) {
  main().catch(error => {
    if (shouldCaptureOutputError(error)) {
      captureException(error, {
        component: "control-plane",
        stage: "verification",
      });
    }

    const message = getErrorMessage(error);
    if (error instanceof WeeklyDigestE2EError) {
      console.error(`weekly_digest_e2e_error[${error.code}]: ${message}`);
    } else {
      console.error(`weekly_digest_e2e_error: ${message}`);
    }

    console.error(buildUsageMessage());
    process.exit(1);
  });
}
