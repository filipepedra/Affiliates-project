import { randomUUID } from "crypto";
import * as Sentry from "@sentry/nextjs";
import { formatInTimeZone } from "date-fns-tz";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/utils";
import { captureServerAnalyticsEvent } from "@/lib/posthog";
import { listWeeklyDigestMonitoringRuns } from "@/lib/notifications/adapters/prisma/notification-run-repository";
import {
  runWeeklyDigestManualTrigger,
  type WeeklyDigestManualTriggerMode,
} from "@/lib/notifications/control-plane/weekly-digest-manual-trigger";
import type { NotificationRunInput } from "@/lib/notifications/contracts";
import {
  buildWeeklyDigestLogContext,
  buildWeeklyDigestSentryTags,
  getObservabilityErrorClass,
  hashNotificationRef,
  WEEKLY_DIGEST_ANALYTICS_EVENTS,
  WEEKLY_DIGEST_COMPONENT,
  WEEKLY_DIGEST_STAGE,
} from "@/lib/notifications/observability";
import {
  getWeeklyPeriodFromWeekRef,
  type WeeklySnapshotPeriod,
} from "@/lib/notifications/weekly-snapshot";
import { prisma } from "@/lib/prisma";
import {
  serializeManualWeeklyDigestMonitoringResponse,
  serializeManualWeeklyDigestTriggerResponse,
} from "@/lib/serializers/notification-manual-trigger";
import {
  buildManualWeeklyDigestMonitoringQueryInput,
  manualWeeklyDigestMonitoringQuerySchema,
  type ManualWeeklyDigestMonitoringQuery,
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
  const canonicalPeriod = getWeeklyPeriodFromWeekRef(weekRef);

  return {
    period: canonicalPeriod,
    canonicalPeriodKey: canonicalPeriod.weekRef,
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

  return WEEKLY_DIGEST_STAGE.manualTrigger;
}

function getPublicStatus(
  response: ReturnType<typeof serializeManualWeeklyDigestTriggerResponse>
): "blocked_or_skipped" | "queued" | "sent" | "failed" {
  if (response.operationalStatus.failed) {
    return "failed";
  }

  if (response.operationalStatus.sent) {
    return "sent";
  }

  if (response.operationalStatus.queued) {
    return "queued";
  }

  return "blocked_or_skipped";
}

function buildMonitoringFilterSummary(
  filters: ManualWeeklyDigestMonitoringQuery
) {
  return {
    hasPeriodKey: Boolean(filters.periodKey),
    hasRunStatus: Boolean(filters.runStatus && filters.runStatus.length > 0),
    hasDeliveryStatus: Boolean(
      filters.deliveryStatus && filters.deliveryStatus.length > 0
    ),
    hasOutcome: Boolean(filters.outcome && filters.outcome.length > 0),
    runStatuses: filters.runStatus ?? [],
    deliveryStatuses: filters.deliveryStatus ?? [],
    outcomes: filters.outcome ?? [],
  };
}

function buildMonitoringAnalyticsProperties(params: {
  filters: ManualWeeklyDigestMonitoringQuery | null;
  resultCount?: number;
  errorClass?: string;
}) {
  return {
    has_period_key_filter: Boolean(params.filters?.periodKey),
    has_run_status_filter: Boolean(
      params.filters?.runStatus && params.filters.runStatus.length > 0
    ),
    has_delivery_status_filter: Boolean(
      params.filters?.deliveryStatus && params.filters.deliveryStatus.length > 0
    ),
    has_outcome_filter: Boolean(
      params.filters?.outcome && params.filters.outcome.length > 0
    ),
    limit: params.filters?.limit ?? null,
    ...(params.resultCount !== undefined
      ? {
          result_count: params.resultCount,
        }
      : {}),
    ...(params.errorClass
      ? {
          error_class: params.errorClass,
        }
      : {}),
  };
}

export async function GET(request: Request) {
  const adminResult = await requireAdmin();
  if ("error" in adminResult) {
    return adminResult.error;
  }

  const startedAtMs = Date.now();
  const adminUserId = adminResult.admin.id;
  let filters: ManualWeeklyDigestMonitoringQuery | null = null;

  try {
    const { searchParams } = new URL(request.url);
    const queryResult = manualWeeklyDigestMonitoringQuerySchema.safeParse(
      buildManualWeeklyDigestMonitoringQueryInput(searchParams)
    );

    if (!queryResult.success) {
      return buildErrorResponse(
        400,
        "INVALID_REQUEST",
        queryResult.error.issues[0]?.message ?? "Invalid query parameters"
      );
    }

    filters = queryResult.data;
    const filterSummary = buildMonitoringFilterSummary(filters);

    console.info("manual_weekly_digest_monitoring_requested", {
      ...buildWeeklyDigestLogContext({
        component: WEEKLY_DIGEST_COMPONENT.manualTrigger,
        trigger: "manual",
        stage: WEEKLY_DIGEST_STAGE.manualTrigger,
        periodKey: filters.periodKey ?? "all",
        mode: "monitoring",
      }),
      adminRef: hashNotificationRef(adminUserId),
      filters: filterSummary,
      pagination: {
        limit: filters.limit,
        offset: filters.offset,
      },
    });
    captureServerAnalyticsEvent({
      event: WEEKLY_DIGEST_ANALYTICS_EVENTS.manualMonitoringRequested,
      properties: buildMonitoringAnalyticsProperties({
        filters,
      }),
    });

    const listResult = await listWeeklyDigestMonitoringRuns({
      periodKey: filters.periodKey,
      runStatuses: filters.runStatus,
      deliveryStatuses: filters.deliveryStatus,
      outcomes: filters.outcome,
      limit: filters.limit,
      offset: filters.offset,
    });

    const response = serializeManualWeeklyDigestMonitoringResponse({
      runs: listResult.runs,
      count: listResult.count,
      limit: filters.limit,
      offset: filters.offset,
    });

    console.info("manual_weekly_digest_monitoring_completed", {
      ...buildWeeklyDigestLogContext({
        component: WEEKLY_DIGEST_COMPONENT.manualTrigger,
        trigger: "manual",
        stage: WEEKLY_DIGEST_STAGE.manualTrigger,
        periodKey: filters.periodKey ?? "all",
        mode: "monitoring",
        notificationRunId: response.data[0]?.run.id ?? null,
        notificationDeliveryId: response.data[0]?.deliveries[0]?.id ?? null,
      }),
      adminRef: hashNotificationRef(adminUserId),
      filters: filterSummary,
      pagination: {
        limit: filters.limit,
        offset: filters.offset,
      },
      count: response.count,
      resultCount: response.data.length,
      durationMs: Date.now() - startedAtMs,
    });
    captureServerAnalyticsEvent({
      event: WEEKLY_DIGEST_ANALYTICS_EVENTS.manualMonitoringCompleted,
      properties: buildMonitoringAnalyticsProperties({
        filters,
        resultCount: response.data.length,
      }),
    });

    return NextResponse.json(response);
  } catch (error) {
    const errorClass = getObservabilityErrorClass(error);
    const filterSummary = filters
      ? buildMonitoringFilterSummary(filters)
      : {
          hasPeriodKey: false,
          hasRunStatus: false,
          hasDeliveryStatus: false,
          hasOutcome: false,
          runStatuses: [],
          deliveryStatuses: [],
          outcomes: [],
        };

    console.error("manual_weekly_digest_monitoring_failed", {
      ...buildWeeklyDigestLogContext({
        component: WEEKLY_DIGEST_COMPONENT.manualTrigger,
        trigger: "manual",
        stage: WEEKLY_DIGEST_STAGE.manualTrigger,
        periodKey: filters?.periodKey ?? "unknown",
        mode: "monitoring",
        outcome: "failed",
        errorClass,
      }),
      adminRef: hashNotificationRef(adminUserId),
      filters: filterSummary,
      pagination: {
        limit: filters?.limit ?? null,
        offset: filters?.offset ?? null,
      },
      errorMessage: getErrorMessage(error),
      durationMs: Date.now() - startedAtMs,
    });
    captureServerAnalyticsEvent({
      event: WEEKLY_DIGEST_ANALYTICS_EVENTS.manualMonitoringFailed,
      properties: buildMonitoringAnalyticsProperties({
        filters,
        errorClass,
      }),
    });

    Sentry.captureException(error, {
      tags: {
        ...buildWeeklyDigestSentryTags({
          component: WEEKLY_DIGEST_COMPONENT.manualTrigger,
          stage: WEEKLY_DIGEST_STAGE.manualTrigger,
        }),
        trigger_source: "manual",
      },
      extra: {
        filterSummary,
        limit: filters?.limit ?? null,
        offset: filters?.offset ?? null,
      },
    });

    return buildErrorResponse(
      500,
      "MANUAL_MONITORING_RUNTIME_ERROR",
      "Internal server error"
    );
  }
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
      ...buildWeeklyDigestLogContext({
        component: WEEKLY_DIGEST_COMPONENT.manualTrigger,
        trigger: "manual",
        stage: WEEKLY_DIGEST_STAGE.manualTrigger,
        periodKey: canonicalPeriodKey,
        mode: payload.mode,
        userId: payload.userId,
      }),
      adminRef: hashNotificationRef(adminUserId),
      runtimePeriodKey,
    });
    captureServerAnalyticsEvent({
      event: WEEKLY_DIGEST_ANALYTICS_EVENTS.manualTriggerRequested,
      properties: {
        mode: payload.mode,
        canonical_period_key: canonicalPeriodKey,
      },
    });

    const runtime = await runWeeklyDigestManualTrigger({
      mode: payload.mode,
      input: runtimeInput,
      captureException: (error, context) => {
        runtimeFailureCapturedBySentry = true;

        Sentry.captureException(error, {
          tags: {
            ...buildWeeklyDigestSentryTags({
              component: WEEKLY_DIGEST_COMPONENT.runtime,
              stage:
                typeof context.stage === "string"
                  ? context.stage
                  : WEEKLY_DIGEST_STAGE.manualTrigger,
              deliveryMode: payload.mode === "dry_run" ? "simulated" : "real",
            }),
            trigger_source: "manual",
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
      captureAnalytics: (event, properties) =>
        captureServerAnalyticsEvent({
          event,
          properties,
        }),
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
    const publicStatus = getPublicStatus(response);

    console.info("manual_weekly_digest_trigger_completed", {
      ...buildWeeklyDigestLogContext({
        component: WEEKLY_DIGEST_COMPONENT.manualTrigger,
        trigger: "manual",
        stage: WEEKLY_DIGEST_STAGE.manualTrigger,
        periodKey: canonicalPeriodKey,
        mode: payload.mode,
        userId: payload.userId,
        notificationRunId: response.run?.id ?? null,
        notificationDeliveryId: response.delivery?.id ?? null,
        outcome: response.runtimeOutcome,
      }),
      adminRef: hashNotificationRef(adminUserId),
      runtimePeriodKey,
      reasonCodes: response.reasonCodes,
      publicStatus,
      durationMs: Date.now() - startedAtMs,
    });
    captureServerAnalyticsEvent({
      event: WEEKLY_DIGEST_ANALYTICS_EVENTS.manualTriggerCompleted,
      properties: {
        mode: payload.mode,
        outcome: response.runtimeOutcome,
        public_status: publicStatus,
        canonical_period_key: canonicalPeriodKey,
      },
    });

    return NextResponse.json(response);
  } catch (error) {
    const stage = getRuntimeStage(error);
    const errorClass = getObservabilityErrorClass(error);

    console.error("manual_weekly_digest_trigger_failed", {
      ...buildWeeklyDigestLogContext({
        component: WEEKLY_DIGEST_COMPONENT.manualTrigger,
        trigger: "manual",
        stage,
        periodKey: canonicalPeriodKey ?? "unknown",
        mode: mode ?? undefined,
        userId: targetUserId ?? undefined,
        outcome: "failed",
        errorClass,
      }),
      adminRef: hashNotificationRef(adminUserId),
      runtimePeriodKey,
      errorMessage: getErrorMessage(error),
      durationMs: Date.now() - startedAtMs,
    });
    captureServerAnalyticsEvent({
      event: WEEKLY_DIGEST_ANALYTICS_EVENTS.manualTriggerFailed,
      properties: {
        mode,
        stage,
        error_class: errorClass,
        canonical_period_key: canonicalPeriodKey,
      },
    });

    if (!runtimeFailureCapturedBySentry) {
      Sentry.captureException(error, {
        tags: {
          ...buildWeeklyDigestSentryTags({
            component: WEEKLY_DIGEST_COMPONENT.manualTrigger,
            stage,
            deliveryMode:
              mode === null
                ? undefined
                : mode === "dry_run"
                  ? "simulated"
                  : "real",
          }),
          trigger_source: "manual",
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
