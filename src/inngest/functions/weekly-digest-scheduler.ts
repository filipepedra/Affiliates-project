import { createHash } from "crypto";
import * as Sentry from "@sentry/nextjs";
import { formatInTimeZone, fromZonedTime, toZonedTime } from "date-fns-tz";
import type {
  NotificationDeliverySenderPort,
  NotificationRunInput,
  NotificationRuntimeOutcome,
  WeeklyDigestFreshnessInput,
  ResolveUserPhoneOutput,
} from "@/lib/notifications";
import { captureServerAnalyticsEvent } from "@/lib/posthog";
import {
  createNotificationPayloadRenderer,
  defaultCandidateGeneratorRegistry,
  evaluateWhatsAppWeeklyDigestPolicy,
  evaluateWeeklyDigestFreshness,
  generateInsightCandidates,
  resolveUserPhone,
  runWeeklyDigestForUser,
} from "@/lib/notifications";
import {
  buildWeeklyDigestLogContext,
  buildWeeklyDigestSentryTags,
  getObservabilityErrorClass,
  hashNotificationRef,
  WEEKLY_DIGEST_ANALYTICS_EVENTS,
  WEEKLY_DIGEST_COMPONENT,
  WEEKLY_DIGEST_STAGE,
  type WeeklyDigestDeliveryMode,
} from "@/lib/notifications/observability";
import {
  fetchWeeklyDigestAudienceUsers,
  prefilterWeeklyDigestSchedulerAudience,
  type WeeklyDigestSchedulerAudiencePrefilterResult,
  type WeeklyDigestSchedulerAudienceUser,
} from "@/lib/notifications/scheduler/weekly-digest-audience";
import { chunkItems } from "@/lib/notifications/scheduler/chunk-items";
import { clerkPhoneSource } from "@/lib/notifications/adapters/clerk/clerk-phone-source";
import { createPrismaNotificationDeliveryRepository } from "@/lib/notifications/adapters/prisma/notification-delivery-repository";
import { createPrismaNotificationPolicyHistory } from "@/lib/notifications/adapters/prisma/notification-policy-history";
import { createPrismaNotificationRunRepository } from "@/lib/notifications/adapters/prisma/notification-run-repository";
import { createMetaCloudDeliveryAdapter } from "@/lib/notifications/delivery/whatsapp";
import { buildWeeklySnapshot } from "@/lib/notifications/weekly-snapshot";
import {
  buildManualWeeklyAnalysisCandidate,
  buildWeeklyAnalysisFollowupText,
  buildWeeklyAnalysisPayloadsForPeriod,
  buildWeeklyAnalysisQuickReplyActionKey,
} from "@/lib/notifications/control-plane/weekly-analysis-flow";
import { prisma } from "@/lib/prisma";
import { inngest } from "../client";

export const WEEKLY_DIGEST_SCHEDULER_CRON_UTC = "0 4 * * 1";
export const WEEKLY_DIGEST_TIMEZONE = "America/Sao_Paulo" as const;
const WEEKLY_DIGEST_CONCURRENCY_LIMIT = 10;
const WEEKLY_DIGEST_MAX_ATTEMPTS = 3;

type WeeklyDigestRunDeps = Parameters<typeof runWeeklyDigestForUser>[1];

type WeeklyDigestBatchLogger = Pick<Console, "info" | "warn" | "error">;

type WeeklyDigestRuntimePrismaClient = typeof prisma;

type WeeklyDigestFreshnessRecord = {
  userAccountAccesses: Array<{
    account: { lastTransactionSync: Date | null };
  }>;
  creditCards: Array<{ lastTransactionSync: Date | null }>;
};

type WeeklyDigestFreshnessPrismaClient = {
  user: {
    findUnique: (
      ...args: unknown[]
    ) => Promise<WeeklyDigestFreshnessRecord | null>;
  };
};

class WeeklyDigestFreshnessLookupError extends Error {
  public override cause?: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "WeeklyDigestFreshnessLookupError";
    this.cause = cause;
  }
}

function toWeeklyDigestFreshnessLookupError(
  error: unknown
): WeeklyDigestFreshnessLookupError {
  if (error instanceof WeeklyDigestFreshnessLookupError) {
    return error;
  }

  if (error instanceof Error) {
    return new WeeklyDigestFreshnessLookupError(error.message, error);
  }

  return new WeeklyDigestFreshnessLookupError(
    "Failed to lookup weekly digest freshness.",
    error
  );
}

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

type FreshnessLookupResult =
  | {
      status: "fresh";
      freshness: WeeklyDigestFreshnessInput;
      attempts: number;
    }
  | {
      status: "stale";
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
  fetchAudienceUsers: () => Promise<WeeklyDigestSchedulerAudienceUser[]>;
  prepareAudience: (params: {
    audienceUsers: WeeklyDigestSchedulerAudienceUser[];
    concurrencyLimit: number;
    captureException: typeof Sentry.captureException;
    logger: WeeklyDigestBatchLogger;
  }) => Promise<WeeklyDigestSchedulerAudiencePrefilterResult>;
  fetchUserFreshness: (userId: string) => Promise<WeeklyDigestFreshnessInput>;
  resolveDeliveryMode: (vercelEnv?: string) => WeeklyDigestDeliveryMode;
  createDeliverySender: (
    mode: WeeklyDigestDeliveryMode
  ) => NotificationDeliverySenderPort;
  createRuntimeDeps: (params: {
    period: WeeklyDigestBatchPeriod;
    deliverySender: NotificationDeliverySenderPort;
    resolvedPhoneByUserId?: Record<string, ResolveUserPhoneOutput>;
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
      ? { userRef: hashNotificationRef(rawUserId) }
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
      ? { userRef: hashNotificationRef(rawUserId) }
      : {}),
  };
}

function classifyUserError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "WeeklyDigestFreshnessLookupError") {
      return "freshness_lookup_failed";
    }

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

async function fetchWeeklyDigestUserFreshness(params: {
  userId: string;
  prismaClient?: WeeklyDigestFreshnessPrismaClient;
}): Promise<WeeklyDigestFreshnessInput> {
  const prismaClient = (params.prismaClient ??
    prisma) as WeeklyDigestFreshnessPrismaClient;

  try {
    const user = await prismaClient.user.findUnique({
      where: {
        id: params.userId,
      },
      select: {
        userAccountAccesses: {
          select: {
            account: {
              select: {
                lastTransactionSync: true,
              },
            },
          },
        },
        creditCards: {
          select: {
            lastTransactionSync: true,
          },
        },
      },
    });

    if (!user) {
      throw new WeeklyDigestFreshnessLookupError(
        "User not found while evaluating weekly digest freshness."
      );
    }

    return {
      accounts: user.userAccountAccesses.map(access => ({
        lastTransactionSync: access.account.lastTransactionSync,
      })),
      creditCards: user.creditCards,
    };
  } catch (error) {
    throw toWeeklyDigestFreshnessLookupError(error);
  }
}

async function resolveFreshnessForWeeklyDigestUser(params: {
  userId: string;
  period: WeeklyDigestBatchPeriod;
  mode: WeeklyDigestDeliveryMode;
  freshnessReferenceAt: Date;
  maxAttempts: number;
  fetchUserFreshness: WeeklyDigestSchedulerDeps["fetchUserFreshness"];
  logger: WeeklyDigestBatchLogger;
}): Promise<FreshnessLookupResult> {
  for (let attempt = 1; attempt <= params.maxAttempts; attempt += 1) {
    try {
      const freshnessInput = await params.fetchUserFreshness(params.userId);
      const freshness = evaluateWeeklyDigestFreshness({
        ...freshnessInput,
        now: params.freshnessReferenceAt,
      });

      if (freshness.status === "stale") {
        params.logger.info("[weekly-digest-scheduler] user_attempt_outcome", {
          ...buildWeeklyDigestLogContext({
            component: WEEKLY_DIGEST_COMPONENT.scheduler,
            trigger: "scheduled",
            stage: WEEKLY_DIGEST_STAGE.userAttemptOutcome,
            periodKey: params.period.periodKey,
            mode: params.mode,
            userId: params.userId,
            outcome: "skipped",
            skipReason: "open_finance_data_stale",
          }),
          attempt,
          freshnessDays: freshness.freshnessDays,
          latestTransactionSyncAt:
            freshness.latestTransactionSyncAt?.toISOString() ?? null,
        });

        return {
          status: "stale",
          attempts: attempt,
        };
      }

      return {
        status: "fresh",
        freshness: freshnessInput,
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
    startAt: formatZonedIso(startInstant),
    endAt: formatZonedIso(endInstant),
    periodKey: `${isoWeekYear}-W${isoWeek}`,
  };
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
  resolvedPhoneByUserId?: Record<string, ResolveUserPhoneOutput>;
}): WeeklyDigestRunDeps {
  const prismaClient = (params.prismaClient ?? prisma) as typeof prisma;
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
            weekDefinition: "monday_to_sunday",
            timezone: WEEKLY_DIGEST_TIMEZONE,
            weekRef: params.period.weekRef,
            startAt: input.period.startAt,
            endAt: input.period.endAt,
          },
        });
      },
    },
    insightGenerator: {
      async generateCandidates({ input, snapshot }) {
        const candidates = await generateInsightCandidates({
          input,
          snapshot,
          registry: defaultCandidateGeneratorRegistry,
        });
        const actionKey = buildWeeklyAnalysisQuickReplyActionKey(
          params.period.weekRef
        );
        const hasMovement = candidates.some(
          c => c.eligible && c.notificationKind === "weekly_digest"
        );
        return candidates.map(candidate =>
          candidate.notificationKind === "weekly_digest"
            ? buildManualWeeklyAnalysisCandidate(candidate, {
                hasMovement,
                actionKey,
              })
            : candidate
        );
      },
    },
    payloadRenderer,
    runRepository,
    deliveryRepository,
    deliverySender: params.deliverySender,
    resolvePhone: async ({ userId }) => {
      const cachedResolution = params.resolvedPhoneByUserId?.[userId];
      if (cachedResolution) {
        return cachedResolution;
      }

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
  fetchAudienceUsers: () =>
    fetchWeeklyDigestAudienceUsers({ prismaClient: prisma }),
  prepareAudience: ({
    audienceUsers,
    concurrencyLimit,
    captureException,
    logger,
  }) =>
    prefilterWeeklyDigestSchedulerAudience({
      users: audienceUsers,
      clerkPhoneSource,
      prismaClient: prisma,
      concurrencyLimit,
      captureException,
      logger,
    }),
  fetchUserFreshness: userId => fetchWeeklyDigestUserFreshness({ userId }),
  resolveDeliveryMode: resolveWeeklyDigestDeliveryMode,
  createDeliverySender: createWeeklyDigestDeliverySender,
  createRuntimeDeps: ({ period, deliverySender, resolvedPhoneByUserId }) =>
    createWeeklyDigestRuntimeDeps({
      period,
      deliverySender,
      resolvedPhoneByUserId,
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
  freshnessReferenceAt: Date;
  maxAttempts: number;
  runWeeklyDigestForUserImpl: typeof runWeeklyDigestForUser;
  runtimeDeps: WeeklyDigestRunDeps;
  fetchUserFreshness: WeeklyDigestSchedulerDeps["fetchUserFreshness"];
  deliverySender: NotificationDeliverySenderPort;
  captureException: typeof Sentry.captureException;
  logger: WeeklyDigestBatchLogger;
}): Promise<UserAttemptResult> {
  const userRef = hashNotificationRef(params.userId);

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

  const freshnessResult = await resolveFreshnessForWeeklyDigestUser({
    userId: params.userId,
    period: params.period,
    mode: params.mode,
    freshnessReferenceAt: params.freshnessReferenceAt,
    maxAttempts: params.maxAttempts,
    fetchUserFreshness: params.fetchUserFreshness,
    logger: params.logger,
  });

  if (freshnessResult.status === "stale") {
    return {
      status: "succeeded",
      outcome: "skipped",
      attempts: freshnessResult.attempts,
    };
  }

  if (freshnessResult.status === "failed") {
    params.logger.error("[weekly-digest-scheduler] user_terminal_failure", {
      ...buildWeeklyDigestLogContext({
        component: WEEKLY_DIGEST_COMPONENT.scheduler,
        trigger: "scheduled",
        stage: WEEKLY_DIGEST_STAGE.userTerminalFailure,
        periodKey: params.period.periodKey,
        mode: params.mode,
        userId: params.userId,
        outcome: "failed",
        errorClass: freshnessResult.errorClass,
      }),
      attempts: freshnessResult.attempts,
      maxAttempts: params.maxAttempts,
    });

    params.captureException(freshnessResult.error, {
      level: "warning",
      tags: {
        ...buildWeeklyDigestSentryTags({
          component: WEEKLY_DIGEST_COMPONENT.scheduler,
          stage: WEEKLY_DIGEST_STAGE.userTerminalFailure,
          deliveryMode: params.mode,
        }),
        error_class: freshnessResult.errorClass,
      },
      extra: {
        userRef,
        periodKey: params.period.periodKey,
        attempt: freshnessResult.attempts,
        maxAttempts: params.maxAttempts,
      },
    });

    return {
      status: "failed",
      attempts: freshnessResult.attempts,
      errorClass: freshnessResult.errorClass,
      error: freshnessResult.error,
    };
  }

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

      if (
        (result.outcome === "queued" || result.outcome === "sent") &&
        result.snapshot
      ) {
        try {
          const actionKey = buildWeeklyAnalysisQuickReplyActionKey(
            params.period.weekRef
          );
          const hasMovement = result.candidates.some(
            c => c.eligible && c.notificationKind === "weekly_digest"
          );
          const composition = await buildWeeklyAnalysisPayloadsForPeriod({
            input: runtimeInput,
            snapshot: result.snapshot,
            hasMovement,
            actionKey,
          });
          const followupPayload = composition.payloads[0];
          if (followupPayload) {
            const followupText =
              buildWeeklyAnalysisFollowupText(followupPayload);
            await prisma.notificationRun.update({
              where: { id: result.run.id },
              data: {
                meta: {
                  ...(result.run.meta &&
                  typeof result.run.meta === "object" &&
                  !Array.isArray(result.run.meta)
                    ? (result.run.meta as Record<string, unknown>)
                    : {}),
                  preGeneratedFollowupText: followupText,
                  preGeneratedFollowupGenerationMode:
                    composition.generationMode,
                  preGeneratedAt: new Date().toISOString(),
                },
              },
            });
          }
        } catch (preGenError) {
          params.captureException(preGenError, {
            extra: {
              stage: "pre_generate_weekly_followup",
              userId: params.userId,
              periodKey: params.period.periodKey,
            },
          });
        }
      }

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
    const audienceUsers = await deps.fetchAudienceUsers();

    deps.logger.info("[weekly-digest-scheduler] audience_selected", {
      ...buildWeeklyDigestLogContext({
        component: WEEKLY_DIGEST_COMPONENT.scheduler,
        trigger: "scheduled",
        stage: WEEKLY_DIGEST_STAGE.audienceSelected,
        periodKey: period.periodKey,
        mode,
      }),
      audienceSize: audienceUsers.length,
    });

    const prefilteredAudience = await deps.prepareAudience({
      audienceUsers,
      concurrencyLimit: deps.concurrencyLimit,
      captureException: deps.captureException,
      logger: deps.logger,
    });

    deps.logger.info("[weekly-digest-scheduler] audience_prefiltered", {
      ...buildWeeklyDigestLogContext({
        component: WEEKLY_DIGEST_COMPONENT.scheduler,
        trigger: "scheduled",
        stage: WEEKLY_DIGEST_STAGE.audiencePrefiltered,
        periodKey: period.periodKey,
        mode,
      }),
      audienceSizeBeforePrefilter:
        prefilteredAudience.stats.audienceSizeBeforePrefilter,
      audienceSizeAfterPrefilter:
        prefilteredAudience.stats.audienceSizeAfterPrefilter,
      materializedPhoneCount: prefilteredAudience.stats.materializedPhoneCount,
      excludedByConsentCount: prefilteredAudience.stats.excludedByConsentCount,
      excludedByContactCount: prefilteredAudience.stats.excludedByContactCount,
    });

    const deliverySender = deps.createDeliverySender(mode);
    const runtimeDeps = deps.createRuntimeDeps({
      period,
      deliverySender,
      resolvedPhoneByUserId: prefilteredAudience.resolvedPhonesByUserId,
    });

    const counters = {
      processed: 0,
      sent: 0,
      skipped: 0,
      failed: 0,
    };

    const userChunks = chunkItems(
      prefilteredAudience.users.map(user => user.id),
      deps.concurrencyLimit
    );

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
            freshnessReferenceAt: startedAtDate,
            runtimeDeps,
            fetchUserFreshness: deps.fetchUserFreshness,
            deliverySender,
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
      audienceSize: prefilteredAudience.users.length,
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
        audienceSizeBeforePrefilter: audienceUsers.length,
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
