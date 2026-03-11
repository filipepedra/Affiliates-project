import { createHash } from "crypto";
import * as Sentry from "@sentry/nextjs";
import { ConsentStatus } from "@prisma/client";
import { formatInTimeZone, fromZonedTime, toZonedTime } from "date-fns-tz";
import type {
  NotificationDeliverySenderPort,
  NotificationRunInput,
  NotificationRuntimeOutcome,
} from "@/lib/notifications";
import { captureServerAnalyticsEvent } from "@/lib/posthog";
import {
  createNotificationPayloadRenderer,
  defaultCandidateGeneratorRegistry,
  evaluateWhatsAppWeeklyDigestPolicy,
  generateInsightCandidates,
  resolveUserPhone,
  runWeeklyDigestForUser,
} from "@/lib/notifications";
import {
  buildWeeklyDigestLogContext,
  buildWeeklyDigestSentryTags,
  getObservabilityErrorClass,
  hashNotificationUserRef,
  WEEKLY_DIGEST_ANALYTICS_EVENTS,
  WEEKLY_DIGEST_COMPONENT,
  WEEKLY_DIGEST_STAGE,
  type WeeklyDigestDeliveryMode,
} from "@/lib/notifications/observability";
import { clerkPhoneSource } from "@/lib/notifications/adapters/clerk/clerk-phone-source";
import { createPrismaNotificationDeliveryRepository } from "@/lib/notifications/adapters/prisma/notification-delivery-repository";
import { createPrismaNotificationPolicyHistory } from "@/lib/notifications/adapters/prisma/notification-policy-history";
import { createPrismaNotificationRunRepository } from "@/lib/notifications/adapters/prisma/notification-run-repository";
import { createMetaCloudDeliveryAdapter } from "@/lib/notifications/delivery/whatsapp";
import { buildWeeklySnapshot } from "@/lib/notifications/weekly-snapshot";
import { prisma } from "@/lib/prisma";
import { inngest } from "../client";

export const WEEKLY_DIGEST_SCHEDULER_CRON_UTC = "0 4 * * 1";
export const WEEKLY_DIGEST_TIMEZONE = "America/Sao_Paulo" as const;
const WEEKLY_DIGEST_CONCURRENCY_LIMIT = 10;
const WEEKLY_DIGEST_MAX_ATTEMPTS = 3;

type WeeklyDigestRunDeps = Parameters<typeof runWeeklyDigestForUser>[1];

type WeeklyDigestBatchLogger = Pick<Console, "info" | "warn" | "error">;

type WeeklyDigestAudiencePrismaClient = {
  consent: {
    findMany: (...args: any[]) => Promise<Array<{ userId: string }>>;
  };
};

type WeeklyDigestRuntimePrismaClient = {
  notificationRun: unknown;
  notificationDelivery: unknown;
  user: {
    findUnique: (...args: any[]) => Promise<any>;
  };
};

type UserAttemptResult =
  | {
      status: "succeeded";
      outcome: NotificationRuntimeOutcome;
      attempts: number;
    }
  | {
      status: "failed";
      attempts: number;
      errorClass: string;
      error: unknown;
    };

export type WeeklyDigestBatchPeriod = {
  kind: "calendar_week";
  weekDefinition: "monday_to_sunday";
  timezone: typeof WEEKLY_DIGEST_TIMEZONE;
  weekRef: string;
  snapshotWeekRef: string;
  startAt: string;
  endAt: string;
  periodKey: string;
};

export type WeeklyDigestBatchSummary = {
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  mode: WeeklyDigestDeliveryMode;
  audienceSize: number;
  processed: number;
  sent: number;
  skipped: number;
  failed: number;
  period: {
    periodKey: string;
    weekRef: string;
    weekDefinition: "monday_to_sunday";
    timezone: typeof WEEKLY_DIGEST_TIMEZONE;
    startAt: string;
    endAt: string;
  };
};

type WeeklyDigestSchedulerDeps = {
  now: () => Date;
  vercelEnv?: string;
  maxAttempts: number;
  concurrencyLimit: number;
  captureMessage: typeof Sentry.captureMessage;
  captureException: typeof Sentry.captureException;
  fetchAudienceUserIds: (batchStartedAt: Date) => Promise<string[]>;
  resolveDeliveryMode: (vercelEnv?: string) => WeeklyDigestDeliveryMode;
  createDeliverySender: (
    mode: WeeklyDigestDeliveryMode
  ) => NotificationDeliverySenderPort;
  createRuntimeDeps: (params: {
    period: WeeklyDigestBatchPeriod;
    deliverySender: NotificationDeliverySenderPort;
  }) => WeeklyDigestRunDeps;
  runWeeklyDigestForUser: typeof runWeeklyDigestForUser;
  logger: WeeklyDigestBatchLogger;
};

function assertValidDate(input: Date, context: string): void {
  if (!(input instanceof Date) || Number.isNaN(input.getTime())) {
    throw new Error(`${context} must be a valid Date`);
  }
}

function formatCalendarDayInTimezone(date: Date): string {
  return formatInTimeZone(date, WEEKLY_DIGEST_TIMEZONE, "yyyy-MM-dd");
}

function formatZonedIso(date: Date): string {
  return formatInTimeZone(
    date,
    WEEKLY_DIGEST_TIMEZONE,
    "yyyy-MM-dd'T'HH:mm:ss.SSSXXX"
  );
}

function buildBatchRunKey(batchStartedAt: Date): string {
  return batchStartedAt.toISOString().replace(/[^0-9TZ]/g, "");
}

const RUNTIME_SENSITIVE_KEYS = new Set([
  "runId",
  "userId",
  "dedupeKey",
  "idempotencyKey",
  "providerRequestKey",
]);

function toRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, unknown>;
}

function sanitizeRuntimeCaptureContext(
  context: unknown
): Record<string, unknown> {
  const parsedContext = toRecord(context);
  const rawUserId = parsedContext.userId;
  const safeContext = Object.fromEntries(
    Object.entries(parsedContext).filter(
      ([key]) => !RUNTIME_SENSITIVE_KEYS.has(key)
    )
  );

  return {
    ...safeContext,
    ...(typeof rawUserId === "string"
      ? { userRef: hashNotificationUserRef(rawUserId) }
      : {}),
  };
}

function sanitizeRuntimeLogEvent(event: unknown): Record<string, unknown> {
  const parsedEvent = toRecord(event);
  const rawUserId = parsedEvent.userId;
  const safeEvent = Object.fromEntries(
    Object.entries(parsedEvent).filter(
      ([key]) => !RUNTIME_SENSITIVE_KEYS.has(key)
    )
  );

  return {
    ...safeEvent,
    ...(typeof rawUserId === "string"
      ? { userRef: hashNotificationUserRef(rawUserId) }
      : {}),
  };
}

function classifyUserError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "NotificationDeliverySendError") {
      return "delivery_send_failed";
    }

    if (
      error.message.includes("cannot persist multiple weekly_digest candidates")
    ) {
      return "runtime_invariant_violation";
    }

    return error.name || "error";
  }

  if (typeof error === "string") {
    return "string_error";
  }

  return "unknown_error";
}

function isRetryableUserError(error: unknown): boolean {
  if (
    error &&
    typeof error === "object" &&
    "name" in error &&
    error.name === "NotificationDeliverySendError" &&
    "normalizedError" in error &&
    typeof (error as { normalizedError?: { failureClass?: string } })
      .normalizedError?.failureClass === "string"
  ) {
    return (
      (error as { normalizedError: { failureClass: string } }).normalizedError
        .failureClass === "retryable"
    );
  }

  if (error instanceof Error) {
    if (
      error.message.includes("cannot persist multiple weekly_digest candidates")
    ) {
      return false;
    }
  }

  return true;
}

function chunkItems<T>(items: T[], chunkSize: number): T[][] {
  if (chunkSize <= 0) {
    throw new Error("chunkSize must be greater than zero");
  }

  const chunks: T[][] = [];

  for (let index = 0; index < items.length; index += chunkSize) {
    chunks.push(items.slice(index, index + chunkSize));
  }

  return chunks;
}

export function computeLastClosedWeeklyDigestPeriod(
  referenceInstant: Date
): WeeklyDigestBatchPeriod {
  assertValidDate(referenceInstant, "referenceInstant");

  const referenceLocal = toZonedTime(referenceInstant, WEEKLY_DIGEST_TIMEZONE);
  const daysSinceMonday = (referenceLocal.getDay() + 6) % 7;
  const currentWeekStartLocal = new Date(
    referenceLocal.getFullYear(),
    referenceLocal.getMonth(),
    referenceLocal.getDate() - daysSinceMonday,
    0,
    0,
    0,
    0
  );

  const lastClosedWeekStartLocal = new Date(currentWeekStartLocal);
  lastClosedWeekStartLocal.setDate(lastClosedWeekStartLocal.getDate() - 7);

  const lastClosedWeekEndLocal = new Date(lastClosedWeekStartLocal);
  lastClosedWeekEndLocal.setDate(lastClosedWeekEndLocal.getDate() + 6);
  lastClosedWeekEndLocal.setHours(23, 59, 59, 999);

  const snapshotWeekRefLocal = new Date(lastClosedWeekStartLocal);
  snapshotWeekRefLocal.setDate(snapshotWeekRefLocal.getDate() - 1);

  const startInstant = fromZonedTime(
    lastClosedWeekStartLocal,
    WEEKLY_DIGEST_TIMEZONE
  );
  const endInstant = fromZonedTime(
    lastClosedWeekEndLocal,
    WEEKLY_DIGEST_TIMEZONE
  );

  const isoWeekYear = formatInTimeZone(
    startInstant,
    WEEKLY_DIGEST_TIMEZONE,
    "RRRR"
  );
  const isoWeek = formatInTimeZone(startInstant, WEEKLY_DIGEST_TIMEZONE, "II");

  return {
    kind: "calendar_week",
    weekDefinition: "monday_to_sunday",
    timezone: WEEKLY_DIGEST_TIMEZONE,
    weekRef: formatCalendarDayInTimezone(startInstant),
    snapshotWeekRef: formatCalendarDayInTimezone(
      fromZonedTime(snapshotWeekRefLocal, WEEKLY_DIGEST_TIMEZONE)
    ),
    startAt: formatZonedIso(startInstant),
    endAt: formatZonedIso(endInstant),
    periodKey: `${isoWeekYear}-W${isoWeek}`,
  };
}

export async function fetchWeeklyDigestAudienceUserIds(params: {
  batchStartedAt: Date;
  prismaClient?: WeeklyDigestAudiencePrismaClient;
}): Promise<string[]> {
  const prismaClient = params.prismaClient ?? prisma;
  const consents = await prismaClient.consent.findMany({
    where: {
      status: ConsentStatus.AUTHORISED,
      OR: [
        { expirationDateTime: null },
        {
          expirationDateTime: {
            gte: params.batchStartedAt,
          },
        },
      ],
    },
    select: {
      userId: true,
    },
    orderBy: {
      userId: "asc",
    },
  });

  return Array.from(new Set(consents.map(consent => consent.userId)));
}

export function buildWeeklyDigestRuntimeInput(params: {
  userId: string;
  period: WeeklyDigestBatchPeriod;
  batchRunKey: string;
  attempt: number;
}): NotificationRunInput {
  const normalizedAttempt = Math.max(1, Math.trunc(params.attempt));
  const idempotencySeed = `${params.userId}:${params.period.periodKey}:batch-${params.batchRunKey}:attempt-${normalizedAttempt}`;

  return {
    userId: params.userId,
    trigger: "scheduled",
    dryRun: false,
    maxNotifications: 1,
    period: {
      kind: "calendar_week",
      startAt: params.period.startAt,
      endAt: params.period.endAt,
      weekDefinition: params.period.weekDefinition,
      label: `weekly_digest:${params.period.periodKey}`,
    },
    idempotency: {
      runId: `weekly_digest_run:${idempotencySeed}`,
      idempotencyKey: `notif:${params.userId}:weekly_digest:${params.period.periodKey}:batch-${params.batchRunKey}:attempt-${normalizedAttempt}`,
      periodKey: params.period.periodKey,
    },
  };
}

function buildSimulatedProviderMessageId(dedupeKey: string): string {
  return `sim-${createHash("sha256").update(dedupeKey).digest("hex").slice(0, 24)}`;
}

export function createSimulatedWeeklyDigestSender(
  logger: Pick<Console, "info"> = console
): NotificationDeliverySenderPort {
  return {
    async send(params) {
      const providerMessageId = buildSimulatedProviderMessageId(
        params.delivery.dedupeKey
      );

      logger.info("[weekly-digest-scheduler] simulated_whatsapp_delivery", {
        ...buildWeeklyDigestLogContext({
          component: WEEKLY_DIGEST_COMPONENT.scheduler,
          trigger: "scheduled",
          stage: WEEKLY_DIGEST_STAGE.sendDelivery,
          periodKey: params.delivery.periodKey,
          mode: "simulated",
          userId: params.delivery.userId,
        }),
        providerMessageId,
      });

      return {
        status: "sent",
        providerMessageId,
        meta: {
          provider: "simulated_whatsapp",
          simulated: true,
          providerRequestKey: params.delivery.dedupeKey,
        },
      };
    },
  };
}

export function resolveWeeklyDigestDeliveryMode(
  vercelEnv?: string
): WeeklyDigestDeliveryMode {
  return vercelEnv === "production" ? "real" : "simulated";
}

export function createWeeklyDigestDeliverySender(
  mode: WeeklyDigestDeliveryMode
): NotificationDeliverySenderPort {
  if (mode === "real") {
    return createMetaCloudDeliveryAdapter();
  }

  return createSimulatedWeeklyDigestSender();
}

export function createWeeklyDigestRuntimeDeps(params: {
  period: WeeklyDigestBatchPeriod;
  deliverySender: NotificationDeliverySenderPort;
  deliveryMode?: WeeklyDigestDeliveryMode;
  prismaClient?: WeeklyDigestRuntimePrismaClient;
  captureException?: typeof Sentry.captureException;
  logger?: WeeklyDigestBatchLogger;
}): WeeklyDigestRunDeps {
  const prismaClient = params.prismaClient ?? prisma;
  const runRepository = createPrismaNotificationRunRepository(prismaClient);
  const deliveryRepository =
    createPrismaNotificationDeliveryRepository(prismaClient);
  const history = createPrismaNotificationPolicyHistory(prismaClient);
  const payloadRenderer = createNotificationPayloadRenderer();

  return {
    snapshotBuilder: {
      async buildSnapshot(input) {
        return buildWeeklySnapshot({
          userId: input.userId,
          period: {
            kind: "calendar_week",
            weekDefinition: "sunday_to_saturday",
            timezone: WEEKLY_DIGEST_TIMEZONE,
            weekRef: params.period.snapshotWeekRef,
            startAt: input.period.startAt,
            endAt: input.period.endAt,
          },
        });
      },
    },
    insightGenerator: {
      generateCandidates({ input, snapshot }) {
        return generateInsightCandidates({
          input,
          snapshot,
          registry: defaultCandidateGeneratorRegistry,
        });
      },
    },
    payloadRenderer,
    runRepository,
    deliveryRepository,
    deliverySender: params.deliverySender,
    resolvePhone: async ({ userId }) => {
      const user = await prismaClient.user.findUnique({
        where: {
          id: userId,
        },
        select: {
          id: true,
          clerkId: true,
          phone: true,
          whatsappOptIn: true,
        },
      });

      if (!user) {
        throw new Error("User not found for weekly digest runtime.");
      }

      return resolveUserPhone(
        {
          userId: user.id,
          clerkUserId: user.clerkId,
          fallbackUserPhone: user.phone,
          whatsappOptIn: user.whatsappOptIn,
        },
        {
          clerkPhoneSource,
        }
      );
    },
    evaluatePolicy: ({
      notificationKind,
      runInput,
      snapshot,
      phoneResolution,
    }) =>
      evaluateWhatsAppWeeklyDigestPolicy(
        {
          notificationKind,
          runInput,
          snapshot,
          phoneResolution,
        },
        { history }
      ),
    captureException: (error, context) =>
      params.captureException?.(error, {
        tags: buildWeeklyDigestSentryTags({
          component: WEEKLY_DIGEST_COMPONENT.runtime,
          stage:
            typeof context.stage === "string"
              ? context.stage
              : WEEKLY_DIGEST_STAGE.sendDelivery,
          deliveryMode: params.deliveryMode,
        }),
        extra: sanitizeRuntimeCaptureContext(context),
      }),
    captureAnalytics: (event, properties) =>
      captureServerAnalyticsEvent({
        event,
        properties: {
          delivery_mode: params.deliveryMode,
          ...properties,
        },
      }),
    log: event =>
      (params.logger ?? console).info(
        "[weekly-digest-runtime] event",
        sanitizeRuntimeLogEvent(event)
      ),
  };
}

const defaultSchedulerDeps: WeeklyDigestSchedulerDeps = {
  now: () => new Date(),
  vercelEnv: process.env.VERCEL_ENV,
  maxAttempts: WEEKLY_DIGEST_MAX_ATTEMPTS,
  concurrencyLimit: WEEKLY_DIGEST_CONCURRENCY_LIMIT,
  captureMessage: Sentry.captureMessage,
  captureException: Sentry.captureException,
  fetchAudienceUserIds: batchStartedAt =>
    fetchWeeklyDigestAudienceUserIds({ batchStartedAt }),
  resolveDeliveryMode: resolveWeeklyDigestDeliveryMode,
  createDeliverySender: createWeeklyDigestDeliverySender,
  createRuntimeDeps: ({ period, deliverySender }) =>
    createWeeklyDigestRuntimeDeps({
      period,
      deliverySender,
      deliveryMode: resolveWeeklyDigestDeliveryMode(process.env.VERCEL_ENV),
      captureException: Sentry.captureException,
      logger: console,
    }),
  runWeeklyDigestForUser,
  logger: console,
};

async function runSingleUserWithRetries(params: {
  userId: string;
  period: WeeklyDigestBatchPeriod;
  batchRunKey: string;
  mode: WeeklyDigestDeliveryMode;
  maxAttempts: number;
  runWeeklyDigestForUserImpl: typeof runWeeklyDigestForUser;
  runtimeDeps: WeeklyDigestRunDeps;
  captureException: typeof Sentry.captureException;
  logger: WeeklyDigestBatchLogger;
}): Promise<UserAttemptResult> {
  const userRef = hashNotificationUserRef(params.userId);

  params.logger.info("[weekly-digest-scheduler] user_started", {
    ...buildWeeklyDigestLogContext({
      component: WEEKLY_DIGEST_COMPONENT.scheduler,
      trigger: "scheduled",
      stage: WEEKLY_DIGEST_STAGE.userStarted,
      periodKey: params.period.periodKey,
      mode: params.mode,
      userId: params.userId,
    }),
  });

  for (let attempt = 1; attempt <= params.maxAttempts; attempt += 1) {
    const runtimeInput = buildWeeklyDigestRuntimeInput({
      userId: params.userId,
      period: params.period,
      batchRunKey: params.batchRunKey,
      attempt,
    });

    params.logger.info("[weekly-digest-scheduler] user_attempt_started", {
      ...buildWeeklyDigestLogContext({
        component: WEEKLY_DIGEST_COMPONENT.scheduler,
        trigger: "scheduled",
        stage: WEEKLY_DIGEST_STAGE.userAttemptStarted,
        periodKey: params.period.periodKey,
        mode: params.mode,
        userId: params.userId,
      }),
      attempt,
      maxAttempts: params.maxAttempts,
    });

    try {
      const result = await params.runWeeklyDigestForUserImpl(
        runtimeInput,
        params.runtimeDeps
      );

      params.logger.info("[weekly-digest-scheduler] user_attempt_outcome", {
        ...buildWeeklyDigestLogContext({
          component: WEEKLY_DIGEST_COMPONENT.scheduler,
          trigger: "scheduled",
          stage: WEEKLY_DIGEST_STAGE.userAttemptOutcome,
          periodKey: params.period.periodKey,
          mode: params.mode,
          userId: params.userId,
          outcome: result.outcome,
        }),
        attempt,
      });

      return {
        status: "succeeded",
        outcome: result.outcome,
        attempts: attempt,
      };
    } catch (error) {
      const errorClass = classifyUserError(error);
      const canRetry =
        isRetryableUserError(error) && attempt < params.maxAttempts;

      params.logger.warn("[weekly-digest-scheduler] user_attempt_failed", {
        ...buildWeeklyDigestLogContext({
          component: WEEKLY_DIGEST_COMPONENT.scheduler,
          trigger: "scheduled",
          stage: WEEKLY_DIGEST_STAGE.userAttemptFailed,
          periodKey: params.period.periodKey,
          mode: params.mode,
          userId: params.userId,
          outcome: "failed",
          errorClass,
        }),
        attempt,
        maxAttempts: params.maxAttempts,
        retrying: canRetry,
      });

      if (!canRetry) {
        params.logger.error("[weekly-digest-scheduler] user_terminal_failure", {
          ...buildWeeklyDigestLogContext({
            component: WEEKLY_DIGEST_COMPONENT.scheduler,
            trigger: "scheduled",
            stage: WEEKLY_DIGEST_STAGE.userTerminalFailure,
            periodKey: params.period.periodKey,
            mode: params.mode,
            userId: params.userId,
            outcome: "failed",
            errorClass,
          }),
          attempts: attempt,
          maxAttempts: params.maxAttempts,
        });

        params.captureException(error, {
          level: "warning",
          tags: {
            ...buildWeeklyDigestSentryTags({
              component: WEEKLY_DIGEST_COMPONENT.scheduler,
              stage: WEEKLY_DIGEST_STAGE.userTerminalFailure,
              deliveryMode: params.mode,
            }),
            error_class: errorClass,
          },
          extra: {
            userRef,
            periodKey: params.period.periodKey,
            attempt,
            maxAttempts: params.maxAttempts,
          },
        });

        return {
          status: "failed",
          attempts: attempt,
          errorClass,
          error,
        };
      }
    }
  }

  return {
    status: "failed",
    attempts: params.maxAttempts,
    errorClass: "max_attempts_exhausted",
    error: new Error("Max attempts exhausted."),
  };
}

function summarizeOutcomeCounters(
  counters: Pick<
    WeeklyDigestBatchSummary,
    "processed" | "sent" | "skipped" | "failed"
  >,
  outcome: NotificationRuntimeOutcome
): void {
  counters.processed += 1;

  if (outcome === "queued" || outcome === "sent") {
    counters.sent += 1;
    return;
  }

  if (outcome === "skipped") {
    counters.skipped += 1;
    return;
  }

  counters.failed += 1;
}

function captureBatchHeartbeat(params: {
  captureMessage: typeof Sentry.captureMessage;
  status: "started" | "completed" | "failed";
  mode: WeeklyDigestDeliveryMode;
  period: WeeklyDigestBatchPeriod;
  extra?: Record<string, unknown>;
}): void {
  const stage =
    params.status === "started"
      ? WEEKLY_DIGEST_STAGE.batchStarted
      : params.status === "completed"
        ? WEEKLY_DIGEST_STAGE.batchCompleted
        : WEEKLY_DIGEST_STAGE.batchFailed;

  params.captureMessage(
    `inngest.notifications.weekly-digest-scheduler.${params.status}`,
    {
      level: params.status === "failed" ? "error" : "info",
      tags: {
        ...buildWeeklyDigestSentryTags({
          component: WEEKLY_DIGEST_COMPONENT.scheduler,
          stage,
          deliveryMode: params.mode,
        }),
        trigger: "cron",
        trigger_source: "inngest-cron",
        heartbeat_status: params.status,
      },
      extra: {
        periodKey: params.period.periodKey,
        periodStartAt: params.period.startAt,
        periodEndAt: params.period.endAt,
        ...(params.extra ?? {}),
      },
    }
  );
}

export async function runWeeklyDigestScheduler(
  customDeps: Partial<WeeklyDigestSchedulerDeps> = {}
): Promise<WeeklyDigestBatchSummary> {
  const deps: WeeklyDigestSchedulerDeps = {
    ...defaultSchedulerDeps,
    ...customDeps,
  };

  const startedAtDate = deps.now();
  assertValidDate(startedAtDate, "scheduler start time");

  const period = computeLastClosedWeeklyDigestPeriod(startedAtDate);
  const mode = deps.resolveDeliveryMode(deps.vercelEnv);
  const batchRunKey = buildBatchRunKey(startedAtDate);

  deps.logger.info("[weekly-digest-scheduler] batch_started", {
    ...buildWeeklyDigestLogContext({
      component: WEEKLY_DIGEST_COMPONENT.scheduler,
      trigger: "scheduled",
      stage: WEEKLY_DIGEST_STAGE.batchStarted,
      periodKey: period.periodKey,
      mode,
    }),
    periodStartAt: period.startAt,
    periodEndAt: period.endAt,
    timezone: period.timezone,
  });
  captureServerAnalyticsEvent({
    event: WEEKLY_DIGEST_ANALYTICS_EVENTS.schedulerStarted,
    properties: {
      delivery_mode: mode,
      period_key: period.periodKey,
    },
  });

  captureBatchHeartbeat({
    captureMessage: deps.captureMessage,
    status: "started",
    mode,
    period,
  });

  try {
    const audienceUserIds = await deps.fetchAudienceUserIds(startedAtDate);

    deps.logger.info("[weekly-digest-scheduler] audience_selected", {
      ...buildWeeklyDigestLogContext({
        component: WEEKLY_DIGEST_COMPONENT.scheduler,
        trigger: "scheduled",
        stage: WEEKLY_DIGEST_STAGE.audienceSelected,
        periodKey: period.periodKey,
        mode,
      }),
      audienceSize: audienceUserIds.length,
    });

    const deliverySender = deps.createDeliverySender(mode);
    const runtimeDeps = deps.createRuntimeDeps({
      period,
      deliverySender,
    });

    const counters = {
      processed: 0,
      sent: 0,
      skipped: 0,
      failed: 0,
    };

    const userChunks = chunkItems(audienceUserIds, deps.concurrencyLimit);

    for (const userChunk of userChunks) {
      const chunkResults = await Promise.all(
        userChunk.map(userId =>
          runSingleUserWithRetries({
            userId,
            period,
            batchRunKey,
            mode,
            maxAttempts: deps.maxAttempts,
            runWeeklyDigestForUserImpl: deps.runWeeklyDigestForUser,
            runtimeDeps,
            captureException: deps.captureException,
            logger: deps.logger,
          })
        )
      );

      for (const result of chunkResults) {
        if (result.status === "failed") {
          counters.processed += 1;
          counters.failed += 1;
          continue;
        }

        summarizeOutcomeCounters(counters, result.outcome);
      }
    }

    const finishedAtDate = deps.now();
    assertValidDate(finishedAtDate, "scheduler finish time");
    const durationMs = finishedAtDate.getTime() - startedAtDate.getTime();

    const summary: WeeklyDigestBatchSummary = {
      startedAt: startedAtDate.toISOString(),
      finishedAt: finishedAtDate.toISOString(),
      durationMs,
      mode,
      audienceSize: audienceUserIds.length,
      processed: counters.processed,
      sent: counters.sent,
      skipped: counters.skipped,
      failed: counters.failed,
      period: {
        periodKey: period.periodKey,
        weekRef: period.weekRef,
        weekDefinition: period.weekDefinition,
        timezone: period.timezone,
        startAt: period.startAt,
        endAt: period.endAt,
      },
    };

    deps.logger.info("[weekly-digest-scheduler] batch_completed", {
      ...buildWeeklyDigestLogContext({
        component: WEEKLY_DIGEST_COMPONENT.scheduler,
        trigger: "scheduled",
        stage: WEEKLY_DIGEST_STAGE.batchCompleted,
        periodKey: period.periodKey,
        mode,
      }),
      ...summary,
    });
    captureServerAnalyticsEvent({
      event: WEEKLY_DIGEST_ANALYTICS_EVENTS.schedulerCompleted,
      properties: {
        delivery_mode: mode,
        period_key: period.periodKey,
        audience_size: summary.audienceSize,
        processed: summary.processed,
        sent: summary.sent,
        skipped: summary.skipped,
        failed: summary.failed,
      },
    });

    captureBatchHeartbeat({
      captureMessage: deps.captureMessage,
      status: "completed",
      mode,
      period,
      extra: {
        durationMs,
        audienceSize: summary.audienceSize,
        processed: summary.processed,
        sent: summary.sent,
        skipped: summary.skipped,
        failed: summary.failed,
      },
    });

    return summary;
  } catch (error) {
    const failedAtDate = deps.now();
    assertValidDate(failedAtDate, "scheduler failedAt");
    const durationMs = failedAtDate.getTime() - startedAtDate.getTime();
    const errorMessage =
      error instanceof Error ? error.message : "Unknown error";
    const errorClass = getObservabilityErrorClass(error);

    deps.logger.error("[weekly-digest-scheduler] batch_failed", {
      ...buildWeeklyDigestLogContext({
        component: WEEKLY_DIGEST_COMPONENT.scheduler,
        trigger: "scheduled",
        stage: WEEKLY_DIGEST_STAGE.batchFailed,
        periodKey: period.periodKey,
        mode,
        outcome: "failed",
        errorClass,
      }),
      durationMs,
      errorMessage,
    });
    captureServerAnalyticsEvent({
      event: WEEKLY_DIGEST_ANALYTICS_EVENTS.schedulerFailed,
      properties: {
        delivery_mode: mode,
        period_key: period.periodKey,
        error_class: errorClass,
      },
    });

    captureBatchHeartbeat({
      captureMessage: deps.captureMessage,
      status: "failed",
      mode,
      period,
      extra: {
        durationMs,
        errorClass,
        errorMessage,
      },
    });

    deps.captureException(error, {
      level: "fatal",
      tags: {
        ...buildWeeklyDigestSentryTags({
          component: WEEKLY_DIGEST_COMPONENT.scheduler,
          stage: WEEKLY_DIGEST_STAGE.batchFailed,
          deliveryMode: mode,
        }),
        error_class: errorClass,
      },
      extra: {
        periodKey: period.periodKey,
        batchRunKey,
        durationMs,
      },
    });

    throw error;
  }
}

export const weeklyDigestScheduler = inngest.createFunction(
  {
    id: "weekly-digest-scheduler",
    name: "Weekly Digest Scheduler",
    retries: 0,
  },
  { cron: WEEKLY_DIGEST_SCHEDULER_CRON_UTC },
  async () => runWeeklyDigestScheduler()
);
