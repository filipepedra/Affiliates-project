import { createHash } from "crypto";

export const WEEKLY_DIGEST_NOTIFICATION_KIND = "weekly_digest" as const;
export const WEEKLY_DIGEST_SENTRY_FEATURE =
  "notifications-weekly-digest" as const;

export const WEEKLY_DIGEST_COMPONENT = {
  runtime: "runtime",
  manualTrigger: "manual-trigger",
  scheduler: "scheduler",
  composer: "composer",
  deliveryAdapter: "delivery-adapter",
} as const;

export const WEEKLY_DIGEST_STAGE = {
  createRun: "create_run",
  buildSnapshot: "build_snapshot",
  generateCandidates: "generate_candidates",
  skipNoSignal: "skip_no_signal",
  resolvePhone: "resolve_phone",
  evaluatePolicy: "evaluate_policy",
  skipPolicyBlocked: "skip_policy_blocked",
  createPendingDelivery: "create_pending_delivery",
  renderPayloads: "render_payloads",
  skipDryRun: "skip_dry_run",
  sendDelivery: "send_delivery",
  markDeliverySkipped: "mark_delivery_skipped",
  markDeliveryQueued: "mark_delivery_queued",
  markDeliverySent: "mark_delivery_sent",
  markDeliveryFailed: "mark_delivery_failed",
  markRunCompleted: "mark_run_completed",
  markRunFailed: "mark_run_failed",
  batchStarted: "batch_started",
  audienceSelected: "audience_selected",
  audiencePrefiltered: "audience_prefiltered",
  materializePhone: "materialize_phone",
  batchCompleted: "batch_completed",
  batchFailed: "batch_failed",
  userStarted: "user_started",
  userAttemptStarted: "user_attempt_started",
  userAttemptOutcome: "user_attempt_outcome",
  userAttemptFailed: "user_attempt_failed",
  userTerminalFailure: "user_terminal_failure",
  manualTrigger: "manual_trigger",
} as const;

export const WEEKLY_DIGEST_ANALYTICS_EVENTS = {
  manualTriggerRequested:
    "notifications_weekly_digest_manual_trigger_requested",
  manualTriggerCompleted:
    "notifications_weekly_digest_manual_trigger_completed",
  manualTriggerFailed: "notifications_weekly_digest_manual_trigger_failed",
  manualMonitoringRequested:
    "notifications_weekly_digest_manual_monitoring_requested",
  manualMonitoringCompleted:
    "notifications_weekly_digest_manual_monitoring_completed",
  manualMonitoringFailed:
    "notifications_weekly_digest_manual_monitoring_failed",
  schedulerStarted: "notifications_weekly_digest_scheduler_started",
  schedulerCompleted: "notifications_weekly_digest_scheduler_completed",
  schedulerFailed: "notifications_weekly_digest_scheduler_failed",
  runtimeOutcomeRecorded:
    "notifications_weekly_digest_runtime_outcome_recorded",
} as const;

export type WeeklyDigestComponent =
  (typeof WEEKLY_DIGEST_COMPONENT)[keyof typeof WEEKLY_DIGEST_COMPONENT];
export type WeeklyDigestStage =
  (typeof WEEKLY_DIGEST_STAGE)[keyof typeof WEEKLY_DIGEST_STAGE];
export type WeeklyDigestTriggerMode = "dry_run" | "live";
export type WeeklyDigestDeliveryMode = "real" | "simulated";

export function hashNotificationRef(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

export function getObservabilityErrorClass(error: unknown): string {
  if (error instanceof Error) {
    return error.name || "Error";
  }

  if (typeof error === "string") {
    return "string_error";
  }

  return "unknown_error";
}

export function buildWeeklyDigestSentryTags(params: {
  component: WeeklyDigestComponent;
  stage: string;
  deliveryMode?: WeeklyDigestDeliveryMode;
}): Record<string, string> {
  return {
    feature: WEEKLY_DIGEST_SENTRY_FEATURE,
    component: params.component,
    stage: params.stage,
    notification_kind: WEEKLY_DIGEST_NOTIFICATION_KIND,
    ...(params.deliveryMode ? { delivery_mode: params.deliveryMode } : {}),
  };
}

export function buildWeeklyDigestLogContext(params: {
  component: WeeklyDigestComponent;
  trigger: string;
  stage: string;
  periodKey: string;
  mode?: string;
  outcome?: string;
  runId?: string | null;
  idempotencyKey?: string | null;
  skipReason?: string;
  notificationRunId?: string | null;
  notificationDeliveryId?: string | null;
  userId?: string | null;
  clerkUserId?: string | null;
  errorClass?: string;
  failureClass?: string;
}): Record<string, unknown> {
  return {
    component: params.component,
    notificationKind: WEEKLY_DIGEST_NOTIFICATION_KIND,
    trigger: params.trigger,
    stage: params.stage,
    periodKey: params.periodKey,
    ...(params.mode ? { mode: params.mode } : {}),
    ...(params.outcome ? { outcome: params.outcome } : {}),
    ...(params.runId !== undefined
      ? {
          runRef: params.runId ? hashNotificationRef(params.runId) : null,
        }
      : {}),
    ...(params.idempotencyKey !== undefined
      ? {
          idempotencyRef: params.idempotencyKey
            ? hashNotificationRef(params.idempotencyKey)
            : null,
        }
      : {}),
    ...(params.skipReason ? { skipReason: params.skipReason } : {}),
    ...(params.notificationRunId !== undefined
      ? {
          notificationRunRef: params.notificationRunId
            ? hashNotificationRef(params.notificationRunId)
            : null,
        }
      : {}),
    ...(params.notificationDeliveryId !== undefined
      ? {
          notificationDeliveryRef: params.notificationDeliveryId
            ? hashNotificationRef(params.notificationDeliveryId)
            : null,
        }
      : {}),
    ...(params.userId ? { userRef: hashNotificationRef(params.userId) } : {}),
    ...(params.clerkUserId
      ? { clerkUserRef: hashNotificationRef(params.clerkUserId) }
      : {}),
    ...(params.errorClass ? { errorClass: params.errorClass } : {}),
    ...(params.failureClass ? { failureClass: params.failureClass } : {}),
  };
}
