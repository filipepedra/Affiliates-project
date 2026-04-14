#!/usr/bin/env tsx

import "../load-env";

import { randomUUID } from "crypto";
import {
  NotificationDeliverySendError,
  type NotificationRunInput,
  type NotificationsEngineRunResult,
} from "@/lib/notifications";
import {
  runWeeklyDigestManualTrigger,
  type WeeklyDigestManualTriggerMode,
} from "@/lib/notifications/control-plane/weekly-digest-manual-trigger";
import { readMetaCloudConfig } from "@/lib/notifications/delivery/whatsapp";
import {
  getLastCompleteWeeklyPeriod,
  getWeeklyPeriodFromWeekRef,
  type WeeklySnapshotPeriod,
} from "@/lib/notifications/weekly-snapshot";
import { prisma } from "@/lib/prisma";

type ExitFn = (code: number) => void;

type ParsedArgs = {
  email: string;
  mode: WeeklyDigestManualTriggerMode;
  weekRef?: string;
};

type OperationalSummary = {
  runtimeOutcome: NotificationsEngineRunResult["outcome"];
  reasonCodes: string[];
  notificationRunId: string | null;
  notificationDeliveryId: string | null;
  providerMessageId: string | null;
};

const USAGE =
  "Usage: npm run notifications:send-weekly-digest -- --email <email> --mode dry_run|live [--week-ref YYYY-MM-DD]";
const DEDUPE_REASON_CODES = new Set([
  "DELIVERY_ALREADY_EXISTS_FOR_PERIOD",
  "EQUIVALENT_DELIVERY_ALREADY_SENT_IN_WINDOW",
]);
const PHONE_REASON_CODES = new Set(["PHONE_UNRESOLVED", "PHONE_INVALID"]);

class CliArgumentError extends Error {}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === "string") {
    return error;
  }

  return "Unknown weekly digest CLI failure.";
}

function dedupeReasonCodes(reasonCodes: string[]): string[] {
  return Array.from(new Set(reasonCodes.filter(Boolean)));
}

function readFlagValue(
  args: string[],
  index: number,
  flagName: string
): string {
  const value = args[index + 1];
  if (!value || value.startsWith("--")) {
    throw new CliArgumentError(`Missing value for ${flagName}.`);
  }

  return value;
}

function parseArgs(args: string[]): ParsedArgs {
  let email: string | undefined;
  let mode: WeeklyDigestManualTriggerMode | undefined;
  let weekRef: string | undefined;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (arg === "--email") {
      email = readFlagValue(args, index, "--email");
      index += 1;
      continue;
    }

    if (arg === "--mode") {
      const modeValue = readFlagValue(args, index, "--mode");
      if (modeValue !== "dry_run" && modeValue !== "live") {
        throw new CliArgumentError(
          `Invalid --mode value "${modeValue}". Use dry_run or live.`
        );
      }

      mode = modeValue;
      index += 1;
      continue;
    }

    if (arg === "--week-ref") {
      weekRef = readFlagValue(args, index, "--week-ref");
      index += 1;
      continue;
    }

    throw new CliArgumentError(`Unknown argument "${arg}".`);
  }

  if (!email?.trim()) {
    throw new CliArgumentError("Missing required argument --email.");
  }

  if (!mode) {
    throw new CliArgumentError("Missing required argument --mode.");
  }

  return {
    email: email.trim(),
    mode,
    ...(weekRef?.trim() ? { weekRef: weekRef.trim() } : {}),
  };
}

function resolveSelectedPeriod(weekRef?: string): WeeklySnapshotPeriod {
  if (!weekRef) {
    return getLastCompleteWeeklyPeriod(new Date());
  }

  try {
    return getWeeklyPeriodFromWeekRef(weekRef);
  } catch {
    throw new CliArgumentError(
      "Invalid --week-ref. Use YYYY-MM-DD with a Monday or Sunday reference."
    );
  }
}

function buildRuntimePeriodKey(params: {
  mode: WeeklyDigestManualTriggerMode;
  canonicalPeriodKey: string;
  runId: string;
}): string {
  if (params.mode === "live") {
    return params.canonicalPeriodKey;
  }

  return `${params.canonicalPeriodKey}:dryrun:${params.runId}`;
}

function buildRuntimeInput(params: {
  userId: string;
  mode: WeeklyDigestManualTriggerMode;
  period: WeeklySnapshotPeriod;
}): NotificationRunInput {
  const runId = randomUUID();
  const runtimePeriodKey = buildRuntimePeriodKey({
    mode: params.mode,
    canonicalPeriodKey: params.period.weekRef,
    runId,
  });

  return {
    userId: params.userId,
    trigger: "manual",
    dryRun: params.mode === "dry_run",
    maxNotifications: 1,
    period: params.period,
    idempotency: {
      runId,
      periodKey: runtimePeriodKey,
      idempotencyKey: `notif:${params.userId}:weekly_digest:${runtimePeriodKey}`,
    },
  };
}

function buildOperationalSummary(
  runtime: NotificationsEngineRunResult
): OperationalSummary {
  return {
    runtimeOutcome: runtime.outcome,
    reasonCodes: dedupeReasonCodes(runtime.skipReasonCodes),
    notificationRunId: runtime.run?.id ?? null,
    notificationDeliveryId: runtime.delivery?.id ?? null,
    providerMessageId: runtime.delivery?.providerMessageId ?? null,
  };
}

function assertMetaConfig(): void {
  try {
    readMetaCloudConfig();
  } catch (error) {
    const isConfigError =
      error instanceof NotificationDeliverySendError &&
      error.normalizedError.reasonCode === "configuration_missing";

    if (isConfigError) {
      throw new Error(
        "Meta Cloud WhatsApp configuration is missing or invalid. Check WHATSAPP_META_* environment variables."
      );
    }

    throw error;
  }
}

function assertRuntimeResult(params: {
  mode: WeeklyDigestManualTriggerMode;
  summary: OperationalSummary;
  runtime: NotificationsEngineRunResult;
}): void {
  const reasonCodes = new Set(params.summary.reasonCodes);

  if (params.runtime.outcome === "failed") {
    throw new Error(
      `Weekly digest runtime failed: ${params.runtime.run?.error ?? "Unknown runtime failure."}`
    );
  }

  if (reasonCodes.has("WHATSAPP_OPT_IN_REQUIRED")) {
    throw new Error(
      "Weekly digest blocked: user does not have WhatsApp opt-in enabled."
    );
  }

  if (
    Array.from(reasonCodes).some(reasonCode =>
      PHONE_REASON_CODES.has(reasonCode)
    )
  ) {
    throw new Error(
      "Weekly digest blocked: user phone is not resolvable for WhatsApp delivery."
    );
  }

  if (
    params.mode === "live" &&
    Array.from(reasonCodes).some(reasonCode =>
      DEDUPE_REASON_CODES.has(reasonCode)
    )
  ) {
    throw new Error(
      "Live weekly digest send blocked by dedupe for this period."
    );
  }

  if (params.mode === "live" && params.runtime.outcome === "skipped") {
    throw new Error(
      `Live weekly digest send was skipped. reasonCodes=${params.summary.reasonCodes.join(",") || "none"}`
    );
  }
}

async function resolveUserByEmail(email: string) {
  const users = await prisma.user.findMany({
    where: {
      email: {
        equals: email,
        mode: "insensitive",
      },
    },
    take: 2,
    select: {
      id: true,
      email: true,
    },
  });

  if (users.length > 1) {
    throw new Error(
      `Ambiguous email match for "${email}". More than one user was found.`
    );
  }

  return users[0] ?? null;
}

export async function run(
  args = process.argv.slice(2),
  exitFn: ExitFn = process.exit
): Promise<void> {
  try {
    const { email, mode, weekRef } = parseArgs(args);

    assertMetaConfig();

    const user = await resolveUserByEmail(email);
    if (!user) {
      throw new Error(`User not found for email "${email}".`);
    }

    const period = resolveSelectedPeriod(weekRef);
    const input = buildRuntimeInput({
      userId: user.id,
      mode,
      period,
    });

    const runtime = await runWeeklyDigestManualTrigger({
      mode,
      input,
    });
    const summary = buildOperationalSummary(runtime);

    console.log(JSON.stringify(summary));
    assertRuntimeResult({
      mode,
      summary,
      runtime,
    });
  } catch (error) {
    console.error(getErrorMessage(error));

    if (error instanceof CliArgumentError) {
      console.error(USAGE);
    }

    exitFn(1);
  }
}

if (require.main === module) {
  run().catch(error => {
    console.error(getErrorMessage(error));
    process.exit(1);
  });
}
