import { randomUUID } from "crypto";
import * as Sentry from "@sentry/nextjs";
import { formatInTimeZone } from "date-fns-tz";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/utils";
import {
  runWeeklyDigestManualTrigger,
  type WeeklyDigestManualTriggerMode,
} from "@/lib/notifications/control-plane/weekly-digest-manual-trigger";
import type { NotificationRunInput } from "@/lib/notifications/contracts";
import {
  getWeeklyPeriodFromWeekRef,
  type WeeklySnapshotPeriod,
} from "@/lib/notifications/weekly-snapshot";
import { prisma } from "@/lib/prisma";
import { serializeManualWeeklyDigestTriggerResponse } from "@/lib/serializers/notification-manual-trigger";
import {
  manualWeeklyDigestTriggerRequestSchema,
  type ManualWeeklyDigestTriggerRequest,
} from "@/lib/validations/notifications-admin-trigger";

export const dynamic = "force-dynamic";

const BRAZIL_TIME_ZONE = "America/Sao_Paulo" as const;

type ErrorPayload = {
  success: false;
  error: {
    code: string;
    message: string;
  };
};

function buildErrorResponse(
  status: number,
  code: string,
  message: string
): NextResponse<ErrorPayload> {
  return NextResponse.json(
    {
      success: false,
      error: {
        code,
        message,
      },
    },
    {
      status,
    }
  );
}

function resolveSelectedPeriod(payload: ManualWeeklyDigestTriggerRequest): {
  period: WeeklySnapshotPeriod;
  canonicalPeriodKey: string;
  weekRef?: string;
} {
  if (payload.weekRef) {
    const period = getWeeklyPeriodFromWeekRef(payload.weekRef);
    return {
      period,
      canonicalPeriodKey: period.weekRef,
      weekRef: period.weekRef,
    };
  }

  if (!payload.explicitPeriod) {
    throw new Error("Invalid period selector");
  }

  const startAt = new Date(payload.explicitPeriod.startAt);
  const endAt = new Date(payload.explicitPeriod.endAt);

  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
    throw new Error(
      "explicitPeriod.startAt and explicitPeriod.endAt are invalid"
    );
  }

  const weekRef = formatInTimeZone(startAt, BRAZIL_TIME_ZONE, "yyyy-MM-dd");
  getWeeklyPeriodFromWeekRef(weekRef);

  return {
    period: {
      kind: "calendar_week",
      weekDefinition: "sunday_to_saturday",
      timezone: BRAZIL_TIME_ZONE,
      weekRef,
      startAt: startAt.toISOString(),
      endAt: endAt.toISOString(),
    },
    canonicalPeriodKey: weekRef,
  };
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

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === "string") {
    return error;
  }

  return "Unknown runtime failure";
}

function getRuntimeStage(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "stage" in error &&
    typeof error.stage === "string"
  ) {
    return error.stage;
  }

  return "manual_trigger";
}

export async function POST(request: Request) {
  const adminResult = await requireAdmin();
  if ("error" in adminResult) {
    return adminResult.error;
  }

  const startedAtMs = Date.now();
  const adminUserId = adminResult.admin.id;
  let mode: WeeklyDigestManualTriggerMode | null = null;
  let targetUserId: string | null = null;
  let canonicalPeriodKey: string | null = null;
  let runtimePeriodKey: string | null = null;
  let runtimeFailureCapturedBySentry = false;

  try {
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return buildErrorResponse(400, "INVALID_REQUEST", "Invalid JSON body");
    }

    const payloadResult =
      manualWeeklyDigestTriggerRequestSchema.safeParse(rawBody);
    if (!payloadResult.success) {
      return buildErrorResponse(
        400,
        "INVALID_REQUEST",
        payloadResult.error.issues[0]?.message ?? "Invalid request body"
      );
    }

    const payload = payloadResult.data;
    mode = payload.mode;
    targetUserId = payload.userId;

    const targetUser = await prisma.user.findUnique({
      where: {
        id: payload.userId,
      },
      select: {
        id: true,
      },
    });

    if (!targetUser) {
      return buildErrorResponse(
        404,
        "TARGET_USER_NOT_FOUND",
        "Target user not found"
      );
    }

    let periodSelection: {
      period: WeeklySnapshotPeriod;
      canonicalPeriodKey: string;
      weekRef?: string;
    };
    try {
      periodSelection = resolveSelectedPeriod(payload);
    } catch {
      return buildErrorResponse(
        400,
        "INVALID_PERIOD_SELECTOR",
        "Invalid weekly period selector"
      );
    }

    canonicalPeriodKey = periodSelection.canonicalPeriodKey;

    const runId = randomUUID();
    runtimePeriodKey = buildRuntimePeriodKey({
      mode: payload.mode,
      canonicalPeriodKey,
      runId,
    });
    const idempotencyKey = `notif:${payload.userId}:weekly_digest:${runtimePeriodKey}`;

    const runtimeInput: NotificationRunInput = {
      userId: payload.userId,
      trigger: "manual",
      dryRun: payload.mode === "dry_run",
      maxNotifications: 1,
      period: periodSelection.period,
      idempotency: {
        runId,
        idempotencyKey,
        periodKey: runtimePeriodKey,
      },
    };

    console.info("manual_weekly_digest_trigger_requested", {
      adminUserId,
      targetUserId: payload.userId,
      mode: payload.mode,
      canonicalPeriodKey,
      runtimePeriodKey,
    });

    const runtime = await runWeeklyDigestManualTrigger({
      mode: payload.mode,
      input: runtimeInput,
      captureException: (error, context) => {
        runtimeFailureCapturedBySentry = true;

        Sentry.captureException(error, {
          tags: {
            route: "admin-weekly-digest-trigger",
            mode: payload.mode,
            stage:
              typeof context.stage === "string" ? context.stage : "runtime",
            notificationKind: "weekly_digest",
          },
          extra: {
            canonicalPeriodKey,
            runtimePeriodKey,
            notificationRunId:
              typeof context.notificationRunId === "string"
                ? context.notificationRunId
                : null,
            notificationDeliveryId:
              typeof context.notificationDeliveryId === "string"
                ? context.notificationDeliveryId
                : null,
          },
        });
      },
    });

    const response = serializeManualWeeklyDigestTriggerResponse({
      request: {
        userId: payload.userId,
        mode: payload.mode,
        canonicalPeriodKey,
        runtimePeriodKey,
        ...(periodSelection.weekRef
          ? { weekRef: periodSelection.weekRef }
          : {}),
      },
      runtime,
    });

    console.info("manual_weekly_digest_trigger_completed", {
      adminUserId,
      targetUserId: payload.userId,
      mode: payload.mode,
      canonicalPeriodKey,
      runtimePeriodKey,
      runtimeOutcome: response.runtimeOutcome,
      reasonCodes: response.reasonCodes,
      notificationRunId: response.run?.id ?? null,
      notificationDeliveryId: response.delivery?.id ?? null,
      durationMs: Date.now() - startedAtMs,
    });

    return NextResponse.json(response);
  } catch (error) {
    const stage = getRuntimeStage(error);

    console.error("manual_weekly_digest_trigger_failed", {
      adminUserId,
      targetUserId,
      mode,
      canonicalPeriodKey,
      runtimePeriodKey,
      stage,
      error: getErrorMessage(error),
      durationMs: Date.now() - startedAtMs,
    });

    if (!runtimeFailureCapturedBySentry) {
      Sentry.captureException(error, {
        tags: {
          route: "admin-weekly-digest-trigger",
          mode: mode ?? "unknown",
          stage,
          notificationKind: "weekly_digest",
        },
        extra: {
          canonicalPeriodKey,
          runtimePeriodKey,
          notificationRunId: null,
          notificationDeliveryId: null,
        },
      });
    }

    return buildErrorResponse(
      500,
      "MANUAL_TRIGGER_RUNTIME_ERROR",
      "Internal server error"
    );
  }
}
