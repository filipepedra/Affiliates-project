import type {
  NotificationPayload,
  NotificationRunInput,
  NotificationSnapshot,
} from "../contracts";
import {
  buildWeeklyDigestLogContext,
  getObservabilityErrorClass,
  hashNotificationRef,
  WEEKLY_DIGEST_COMPONENT,
  WEEKLY_DIGEST_NOTIFICATION_KIND,
  WEEKLY_DIGEST_STAGE,
} from "../observability";
import type { ResolveUserPhoneOutput } from "../phone-resolver";
import {
  NotificationDeliverySendError,
  type NormalizedNotificationDeliveryError,
} from "../ports";
import type {
  NotificationDeliveryRepositoryPort,
  NotificationDeliverySenderPort,
  NotificationPayloadRendererPort,
  NotificationRunRepositoryPort,
  NotificationsEnginePort,
  NotificationsEngineRunResult,
  NotificationSnapshotBuilderPort,
  PersistedNotificationDelivery,
  PersistedNotificationRun,
  NotificationInsightGeneratorPort,
} from "../ports";

type MaybePromise<T> = T | Promise<T>;

type PolicyDecision = {
  allowed: boolean;
  reasons: string[];
  channel: "WHATSAPP";
  facts: Record<string, unknown>;
  matchedHistory?: Record<string, unknown>;
};

type RunWeeklyDigestForUserDeps = {
  snapshotBuilder: NotificationSnapshotBuilderPort;
  insightGenerator: NotificationInsightGeneratorPort;
  payloadRenderer: NotificationPayloadRendererPort;
  runRepository: NotificationRunRepositoryPort;
  deliveryRepository: NotificationDeliveryRepositoryPort;
  deliverySender: NotificationDeliverySenderPort;
  resolvePhone(input: { userId: string }): MaybePromise<ResolveUserPhoneOutput>;
  evaluatePolicy(input: {
    notificationKind: "weekly_digest";
    runInput: NotificationRunInput;
    snapshot: NotificationSnapshot;
    phoneResolution: ResolveUserPhoneOutput;
  }): MaybePromise<PolicyDecision>;
  captureException?: (error: unknown, context: Record<string, unknown>) => void;
  captureAnalytics?: (
    event: string,
    properties: Record<string, unknown>
  ) => void;
  log?: (event: Record<string, unknown>) => void;
};
const WHATSAPP_CHANNEL = "WHATSAPP";

type PersistenceEntityType = "run" | "delivery";

class PersistenceError extends Error {
  readonly stage: string;
  readonly entityType: PersistenceEntityType;
  readonly entityRef?: string;

  constructor(params: {
    stage: string;
    entityType: PersistenceEntityType;
    entityId?: string;
    cause: unknown;
  }) {
    super(
      `Persistence failed during ${params.stage} for ${params.entityType}`,
      {
        cause: params.cause,
      }
    );
    this.name = "PersistenceError";
    this.stage = params.stage;
    this.entityType = params.entityType;
    this.entityRef = params.entityId
      ? hashNotificationRef(params.entityId)
      : undefined;
  }
}

async function persistOrThrow<T>(
  stage: string,
  params: {
    entityType: PersistenceEntityType;
    entityId?: string;
    operation: () => Promise<T> | T;
  }
): Promise<T> {
  try {
    return await params.operation();
  } catch (error) {
    throw new PersistenceError({
      stage,
      entityType: params.entityType,
      entityId: params.entityId,
      cause: error,
    });
  }
}

function buildDeliveryDedupeKey(input: NotificationRunInput): string {
  return `${WEEKLY_DIGEST_NOTIFICATION_KIND}:whatsapp:${input.userId}:${input.idempotency.periodKey}`;
}

function summarizeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === "string") {
    return error;
  }

  return "Unknown runtime failure";
}

function dedupeReasonCodes(reasonCodes: string[]): string[] {
  return Array.from(new Set(reasonCodes.filter(Boolean)));
}

function buildDeliveryProviderLogFields(params: {
  providerMessageId?: string | null;
  meta?: Record<string, unknown>;
}): Record<string, unknown> {
  const provider =
    typeof params.meta?.provider === "string"
      ? params.meta.provider
      : undefined;
  const providerTraceId =
    typeof params.meta?.providerTraceId === "string"
      ? params.meta.providerTraceId
      : undefined;

  return {
    ...(provider ? { provider } : {}),
    ...(params.providerMessageId
      ? { providerMessageId: params.providerMessageId }
      : {}),
    ...(providerTraceId ? { providerTraceId } : {}),
  };
}

function buildNormalizedFailureMeta(
  error: NotificationDeliverySendError
): Record<string, unknown> {
  const normalizedError = error.normalizedError;

  return {
    provider: normalizedError.provider,
    failureClass: normalizedError.failureClass,
    providerReasonCode: normalizedError.reasonCode,
    ...(normalizedError.httpStatus !== undefined
      ? { providerHttpStatus: normalizedError.httpStatus }
      : {}),
    ...(normalizedError.providerCode
      ? { providerCode: normalizedError.providerCode }
      : {}),
    ...(normalizedError.providerSubcode
      ? { providerSubcode: normalizedError.providerSubcode }
      : {}),
    ...(normalizedError.providerTraceId
      ? { providerTraceId: normalizedError.providerTraceId }
      : {}),
    ...(normalizedError.retryAfterSeconds !== undefined
      ? { retryAfterSeconds: normalizedError.retryAfterSeconds }
      : {}),
  };
}

function logNormalizedDeliveryFailure(params: {
  log: RunWeeklyDigestForUserDeps["log"];
  input: NotificationRunInput;
  runId: string;
  deliveryId: string;
  error: NotificationDeliverySendError;
  stage: string;
}): void {
  const normalizedError: NormalizedNotificationDeliveryError =
    params.error.normalizedError;

  logEvent(params.log, params.input, {
    event: "notification_delivery_provider_failed",
    level: normalizedError.failureClass === "retryable" ? "warn" : "error",
    stage: params.stage,
    notificationRunId: params.runId,
    notificationDeliveryId: params.deliveryId,
    provider: normalizedError.provider,
    failureClass: normalizedError.failureClass,
    providerReasonCode: normalizedError.reasonCode,
    ...(normalizedError.httpStatus !== undefined
      ? { providerHttpStatus: normalizedError.httpStatus }
      : {}),
    ...(params.error.providerMessageId
      ? { providerMessageId: params.error.providerMessageId }
      : {}),
    ...(normalizedError.providerTraceId
      ? { providerTraceId: normalizedError.providerTraceId }
      : {}),
  });
}

function validatePayloads(
  payloads: NotificationPayload[],
  input: NotificationRunInput
): void {
  if (payloads.length === 0) {
    throw new Error("Payload renderer returned no payloads.");
  }

  for (const payload of payloads) {
    if (payload.notificationKind !== WEEKLY_DIGEST_NOTIFICATION_KIND) {
      throw new Error(
        `Payload ${payload.id} has invalid notificationKind ${payload.notificationKind}.`
      );
    }

    if (payload.metadata.idempotencyKey !== input.idempotency.idempotencyKey) {
      throw new Error(
        `Payload ${payload.id} has invalid idempotencyKey ${payload.metadata.idempotencyKey}.`
      );
    }

    if (!payload.content.title.trim()) {
      throw new Error(`Payload ${payload.id} is missing a title.`);
    }

    if (!payload.content.locale.trim()) {
      throw new Error(`Payload ${payload.id} is missing a locale.`);
    }
  }
}

function logEvent(
  log: RunWeeklyDigestForUserDeps["log"],
  input: NotificationRunInput,
  event: Record<string, unknown>
): void {
  // Defense-in-depth: raw identifiers must never flow through safeEvent.
  // Use buildWeeklyDigestLogContext input fields to produce the sanitized *Ref keys.
  const safeEvent = { ...event };
  delete safeEvent.userId;
  delete safeEvent.clerkUserId;
  delete safeEvent.runId;
  delete safeEvent.idempotencyKey;
  delete safeEvent.notificationRunId;
  delete safeEvent.notificationDeliveryId;

  log?.({
    ...buildWeeklyDigestLogContext({
      component: WEEKLY_DIGEST_COMPONENT.runtime,
      trigger: input.trigger,
      stage:
        typeof event.stage === "string"
          ? event.stage
          : WEEKLY_DIGEST_STAGE.manualTrigger,
      periodKey: input.idempotency.periodKey,
      mode: input.dryRun ? "dry_run" : "live",
      runId: typeof event.runId === "string" ? event.runId : undefined,
      idempotencyKey:
        typeof event.idempotencyKey === "string"
          ? event.idempotencyKey
          : undefined,
      notificationRunId:
        typeof event.notificationRunId === "string" ||
        event.notificationRunId === null
          ? (event.notificationRunId as string | null)
          : undefined,
      notificationDeliveryId:
        typeof event.notificationDeliveryId === "string" ||
        event.notificationDeliveryId === null
          ? (event.notificationDeliveryId as string | null)
          : undefined,
      userId: typeof event.userId === "string" ? event.userId : undefined,
      clerkUserId:
        typeof event.clerkUserId === "string" ? event.clerkUserId : undefined,
      outcome: typeof event.outcome === "string" ? event.outcome : undefined,
      errorClass:
        typeof event.errorClass === "string" ? event.errorClass : undefined,
      failureClass:
        typeof event.failureClass === "string" ? event.failureClass : undefined,
    }),
    dryRun: input.dryRun,
    ...safeEvent,
  });
}

function buildResult(params: {
  outcome: NotificationsEngineRunResult["outcome"];
  run: PersistedNotificationRun;
  delivery: PersistedNotificationDelivery | null;
  snapshot: NotificationsEngineRunResult["snapshot"];
  candidates: NotificationsEngineRunResult["candidates"];
  selectedCandidates: NotificationsEngineRunResult["selectedCandidates"];
  payloads: NotificationsEngineRunResult["payloads"];
  skipReasonCodes: string[];
}): NotificationsEngineRunResult {
  return {
    notificationKind: WEEKLY_DIGEST_NOTIFICATION_KIND,
    outcome: params.outcome,
    run: params.run,
    delivery: params.delivery,
    snapshot: params.snapshot,
    candidates: params.candidates,
    selectedCandidates: params.selectedCandidates,
    payloads: params.payloads,
    skipReasonCodes: params.skipReasonCodes,
  };
}

function requireRun(
  run: PersistedNotificationRun | null
): PersistedNotificationRun {
  if (!run) {
    throw new Error("Notification run is unavailable.");
  }

  return run;
}

function requireDelivery(
  delivery: PersistedNotificationDelivery | null
): PersistedNotificationDelivery {
  if (!delivery) {
    throw new Error("Notification delivery is unavailable.");
  }

  return delivery;
}

export async function runWeeklyDigestForUser(
  input: NotificationRunInput,
  deps: RunWeeklyDigestForUserDeps
): Promise<NotificationsEngineRunResult> {
  let currentStage: string = WEEKLY_DIGEST_STAGE.createRun;
  let run: PersistedNotificationRun | null = null;
  let delivery: PersistedNotificationDelivery | null = null;
  let snapshot: NotificationsEngineRunResult["snapshot"] = null;
  let candidates: NotificationsEngineRunResult["candidates"] = [];
  let selectedCandidates: NotificationsEngineRunResult["selectedCandidates"] =
    [];
  let payloads: NotificationsEngineRunResult["payloads"] = [];

  const engine: NotificationsEnginePort = {
    run: async runInput => {
      currentStage = WEEKLY_DIGEST_STAGE.createRun;
      run = await persistOrThrow(currentStage, {
        entityType: "run",
        operation: () =>
          deps.runRepository.createProcessingRun({
            userId: runInput.userId,
            triggerSource: runInput.trigger,
            notificationType: WEEKLY_DIGEST_NOTIFICATION_KIND,
            periodKey: runInput.idempotency.periodKey,
            dedupeKey: runInput.idempotency.idempotencyKey,
            meta: {
              dryRun: runInput.dryRun,
              maxNotifications: runInput.maxNotifications,
              runId: runInput.idempotency.runId,
            },
          }),
      });

      logEvent(deps.log, runInput, {
        event: "notification_run_created",
        stage: currentStage,
        userId: runInput.userId,
        notificationRunId: run.id,
      });

      try {
        currentStage = WEEKLY_DIGEST_STAGE.buildSnapshot;
        snapshot = await deps.snapshotBuilder.buildSnapshot(runInput);

        logEvent(deps.log, runInput, {
          event: "notification_snapshot_built",
          stage: currentStage,
          notificationRunId: run.id,
        });

        currentStage = WEEKLY_DIGEST_STAGE.generateCandidates;
        candidates = await deps.insightGenerator.generateCandidates({
          input: runInput,
          snapshot,
        });

        const weeklyDigestCandidates = candidates
          .filter(
            candidate =>
              candidate.notificationKind === WEEKLY_DIGEST_NOTIFICATION_KIND
          )
          .sort((left, right) => {
            if (right.priority !== left.priority) {
              return right.priority - left.priority;
            }

            if (right.confidence !== left.confidence) {
              return right.confidence - left.confidence;
            }

            return left.id.localeCompare(right.id);
          });

        selectedCandidates = weeklyDigestCandidates.slice(
          0,
          Math.max(1, runInput.maxNotifications)
        );

        logEvent(deps.log, runInput, {
          event: "notification_candidates_generated",
          stage: currentStage,
          notificationRunId: run.id,
          candidateCount: candidates.length,
          selectedCount: selectedCandidates.length,
        });

        if (selectedCandidates.length > 1) {
          throw new Error(
            "Weekly digest runtime cannot persist multiple weekly_digest candidates in one run."
          );
        }

        const selectedCandidate = selectedCandidates[0];

        if (!selectedCandidate) {
          throw new Error("Weekly digest runtime did not select a candidate.");
        }

        if (!selectedCandidate.eligible) {
          currentStage = WEEKLY_DIGEST_STAGE.skipNoSignal;
          const skipReasonCodes = dedupeReasonCodes(
            selectedCandidate.suppressionReasons ?? ["NO_SIGNAL"]
          );

          delivery = await persistOrThrow(
            WEEKLY_DIGEST_STAGE.createPendingDelivery,
            {
              entityType: "delivery",
              operation: () =>
                deps.deliveryRepository.createPendingDelivery({
                  notificationRunId: requireRun(run).id,
                  userId: runInput.userId,
                  channel: WHATSAPP_CHANNEL,
                  dedupeKey: buildDeliveryDedupeKey(runInput),
                  periodKey: runInput.idempotency.periodKey,
                  destination: null,
                  meta: {
                    notificationKind: WEEKLY_DIGEST_NOTIFICATION_KIND,
                    periodKey: runInput.idempotency.periodKey,
                    dryRun: runInput.dryRun,
                  },
                }),
            }
          );
          delivery = await persistOrThrow(
            WEEKLY_DIGEST_STAGE.markDeliverySkipped,
            {
              entityType: "delivery",
              entityId: requireDelivery(delivery).id,
              operation: () =>
                deps.deliveryRepository.markSkipped({
                  id: requireDelivery(delivery).id,
                  skipReasonCodes,
                  meta: {
                    selectedCandidateId: selectedCandidate.id,
                  },
                }),
            }
          );
          run = await persistOrThrow(WEEKLY_DIGEST_STAGE.markRunCompleted, {
            entityType: "run",
            entityId: requireRun(run).id,
            operation: () =>
              deps.runRepository.markCompleted({
                id: requireRun(run).id,
                meta: {
                  outcome: "skipped",
                  skipReasonCodes,
                },
              }),
          });

          logEvent(deps.log, runInput, {
            event: "notification_candidate_skipped_for_no_signal",
            stage: currentStage,
            notificationRunId: run.id,
            notificationDeliveryId: delivery.id,
            outcome: "skipped",
            skipReasonCodes,
          });

          deps.captureAnalytics?.(
            "notifications_weekly_digest_runtime_outcome_recorded",
            {
              trigger: runInput.trigger,
              stage: currentStage,
              outcome: "skipped",
              delivery_mode: runInput.dryRun ? "simulated" : "real",
            }
          );

          return buildResult({
            outcome: "skipped",
            run,
            delivery,
            snapshot,
            candidates,
            selectedCandidates,
            payloads,
            skipReasonCodes,
          });
        }

        currentStage = WEEKLY_DIGEST_STAGE.resolvePhone;
        const phoneResolution = await deps.resolvePhone({
          userId: runInput.userId,
        });

        currentStage = WEEKLY_DIGEST_STAGE.evaluatePolicy;
        const policyDecision = await deps.evaluatePolicy({
          notificationKind: WEEKLY_DIGEST_NOTIFICATION_KIND,
          runInput,
          snapshot,
          phoneResolution,
        });

        if (!runInput.dryRun && !policyDecision.allowed) {
          currentStage = WEEKLY_DIGEST_STAGE.skipPolicyBlocked;
          const skipReasonCodes = dedupeReasonCodes(policyDecision.reasons);

          delivery = await persistOrThrow(
            WEEKLY_DIGEST_STAGE.createPendingDelivery,
            {
              entityType: "delivery",
              operation: () =>
                deps.deliveryRepository.createPendingDelivery({
                  notificationRunId: requireRun(run).id,
                  userId: runInput.userId,
                  channel: WHATSAPP_CHANNEL,
                  dedupeKey: buildDeliveryDedupeKey(runInput),
                  periodKey: runInput.idempotency.periodKey,
                  destination: phoneResolution.phoneE164,
                  meta: {
                    notificationKind: WEEKLY_DIGEST_NOTIFICATION_KIND,
                    periodKey: runInput.idempotency.periodKey,
                    dryRun: runInput.dryRun,
                  },
                }),
            }
          );
          delivery = await persistOrThrow(
            WEEKLY_DIGEST_STAGE.markDeliverySkipped,
            {
              entityType: "delivery",
              entityId: requireDelivery(delivery).id,
              operation: () =>
                deps.deliveryRepository.markSkipped({
                  id: requireDelivery(delivery).id,
                  skipReasonCodes,
                  meta: {
                    policyAllowed: false,
                    policyReasonCodes: policyDecision.reasons,
                    policyFacts: policyDecision.facts,
                    matchedHistory: policyDecision.matchedHistory ?? null,
                  },
                }),
            }
          );
          run = await persistOrThrow(WEEKLY_DIGEST_STAGE.markRunCompleted, {
            entityType: "run",
            entityId: requireRun(run).id,
            operation: () =>
              deps.runRepository.markCompleted({
                id: requireRun(run).id,
                meta: {
                  outcome: "skipped",
                  skipReasonCodes,
                  policyAllowed: false,
                },
              }),
          });

          logEvent(deps.log, runInput, {
            event: "notification_policy_blocked",
            stage: currentStage,
            notificationRunId: run.id,
            notificationDeliveryId: delivery.id,
            outcome: "skipped",
            skipReasonCodes,
          });

          deps.captureAnalytics?.(
            "notifications_weekly_digest_runtime_outcome_recorded",
            {
              trigger: runInput.trigger,
              stage: currentStage,
              outcome: "skipped",
              delivery_mode: runInput.dryRun ? "simulated" : "real",
            }
          );

          return buildResult({
            outcome: "skipped",
            run,
            delivery,
            snapshot,
            candidates,
            selectedCandidates,
            payloads,
            skipReasonCodes,
          });
        }

        currentStage = WEEKLY_DIGEST_STAGE.createPendingDelivery;
        delivery = await persistOrThrow(currentStage, {
          entityType: "delivery",
          operation: () =>
            deps.deliveryRepository.createPendingDelivery({
              notificationRunId: requireRun(run).id,
              userId: runInput.userId,
              channel: WHATSAPP_CHANNEL,
              dedupeKey: buildDeliveryDedupeKey(runInput),
              periodKey: runInput.idempotency.periodKey,
              destination: phoneResolution.phoneE164,
              meta: {
                notificationKind: WEEKLY_DIGEST_NOTIFICATION_KIND,
                periodKey: runInput.idempotency.periodKey,
                dryRun: runInput.dryRun,
              },
            }),
        });

        currentStage = WEEKLY_DIGEST_STAGE.renderPayloads;
        try {
          payloads = await deps.payloadRenderer.renderPayloads({
            input: runInput,
            snapshot,
            selectedCandidates,
          });
          validatePayloads(payloads, runInput);
        } catch (error) {
          delivery = await persistOrThrow(
            WEEKLY_DIGEST_STAGE.markDeliveryFailed,
            {
              entityType: "delivery",
              entityId: requireDelivery(delivery).id,
              operation: () =>
                deps.deliveryRepository.markFailed({
                  id: requireDelivery(delivery).id,
                  error: summarizeError(error),
                  meta: {
                    stage: currentStage,
                  },
                }),
            }
          );
          run = await persistOrThrow(WEEKLY_DIGEST_STAGE.markRunFailed, {
            entityType: "run",
            entityId: requireRun(run).id,
            operation: () =>
              deps.runRepository.markFailed({
                id: requireRun(run).id,
                error: summarizeError(error),
                meta: {
                  stage: currentStage,
                },
              }),
          });
          throw error;
        }

        logEvent(deps.log, runInput, {
          event: "notification_payloads_rendered",
          stage: currentStage,
          notificationRunId: run.id,
          notificationDeliveryId: delivery.id,
          payloadCount: payloads.length,
        });

        if (runInput.dryRun) {
          currentStage = WEEKLY_DIGEST_STAGE.skipDryRun;
          const skipReasonCodes = dedupeReasonCodes([
            "DRY_RUN",
            ...policyDecision.reasons,
          ]);

          delivery = await persistOrThrow(
            WEEKLY_DIGEST_STAGE.markDeliverySkipped,
            {
              entityType: "delivery",
              entityId: requireDelivery(delivery).id,
              operation: () =>
                deps.deliveryRepository.markSkipped({
                  id: requireDelivery(delivery).id,
                  skipReasonCodes,
                  meta: {
                    policyAllowed: policyDecision.allowed,
                    policyReasonCodes: policyDecision.reasons,
                    policyFacts: policyDecision.facts,
                    matchedHistory: policyDecision.matchedHistory ?? null,
                  },
                }),
            }
          );
          run = await persistOrThrow(WEEKLY_DIGEST_STAGE.markRunCompleted, {
            entityType: "run",
            entityId: requireRun(run).id,
            operation: () =>
              deps.runRepository.markCompleted({
                id: requireRun(run).id,
                meta: {
                  outcome: "skipped",
                  skipReasonCodes,
                  policyAllowed: policyDecision.allowed,
                  payloadCount: payloads.length,
                },
              }),
          });

          logEvent(deps.log, runInput, {
            event: "notification_delivery_skipped_for_dry_run",
            stage: currentStage,
            notificationRunId: run.id,
            notificationDeliveryId: delivery.id,
            outcome: "skipped",
            skipReasonCodes,
          });

          deps.captureAnalytics?.(
            "notifications_weekly_digest_runtime_outcome_recorded",
            {
              trigger: runInput.trigger,
              stage: currentStage,
              outcome: "skipped",
              delivery_mode: "simulated",
            }
          );

          return buildResult({
            outcome: "skipped",
            run,
            delivery,
            snapshot,
            candidates,
            selectedCandidates,
            payloads,
            skipReasonCodes,
          });
        }

        currentStage = WEEKLY_DIGEST_STAGE.sendDelivery;
        try {
          const sendResult = await deps.deliverySender.send({
            run,
            delivery,
            payloads,
          });

          if (sendResult.status === "queued") {
            delivery = await persistOrThrow(
              WEEKLY_DIGEST_STAGE.markDeliveryQueued,
              {
                entityType: "delivery",
                entityId: requireDelivery(delivery).id,
                operation: () =>
                  deps.deliveryRepository.markQueued({
                    id: requireDelivery(delivery).id,
                    providerMessageId: sendResult.providerMessageId,
                    meta: sendResult.meta,
                  }),
              }
            );
            run = await persistOrThrow(WEEKLY_DIGEST_STAGE.markRunCompleted, {
              entityType: "run",
              entityId: requireRun(run).id,
              operation: () =>
                deps.runRepository.markCompleted({
                  id: requireRun(run).id,
                  meta: {
                    outcome: "queued",
                    payloadCount: payloads.length,
                  },
                }),
            });

            logEvent(deps.log, runInput, {
              event: "notification_delivery_queued",
              stage: currentStage,
              notificationRunId: run.id,
              notificationDeliveryId: delivery.id,
              outcome: "queued",
              payloadCount: payloads.length,
              ...buildDeliveryProviderLogFields({
                providerMessageId: sendResult.providerMessageId,
                meta: sendResult.meta,
              }),
            });

            deps.captureAnalytics?.(
              "notifications_weekly_digest_runtime_outcome_recorded",
              {
                trigger: runInput.trigger,
                stage: currentStage,
                outcome: "queued",
                delivery_mode: runInput.dryRun ? "simulated" : "real",
                has_provider_message_id: Boolean(sendResult.providerMessageId),
              }
            );

            return buildResult({
              outcome: "queued",
              run,
              delivery,
              snapshot,
              candidates,
              selectedCandidates,
              payloads,
              skipReasonCodes: [],
            });
          }

          if (sendResult.status === "sent") {
            delivery = await persistOrThrow(
              WEEKLY_DIGEST_STAGE.markDeliverySent,
              {
                entityType: "delivery",
                entityId: requireDelivery(delivery).id,
                operation: () =>
                  deps.deliveryRepository.markSent({
                    id: requireDelivery(delivery).id,
                    providerMessageId: sendResult.providerMessageId,
                    meta: sendResult.meta,
                  }),
              }
            );
            run = await persistOrThrow(WEEKLY_DIGEST_STAGE.markRunCompleted, {
              entityType: "run",
              entityId: requireRun(run).id,
              operation: () =>
                deps.runRepository.markCompleted({
                  id: requireRun(run).id,
                  meta: {
                    outcome: "sent",
                    payloadCount: payloads.length,
                  },
                }),
            });

            logEvent(deps.log, runInput, {
              event: "notification_delivery_sent",
              stage: currentStage,
              notificationRunId: run.id,
              notificationDeliveryId: delivery.id,
              outcome: "sent",
              payloadCount: payloads.length,
              ...buildDeliveryProviderLogFields({
                providerMessageId: sendResult.providerMessageId,
                meta: sendResult.meta,
              }),
            });

            deps.captureAnalytics?.(
              "notifications_weekly_digest_runtime_outcome_recorded",
              {
                trigger: runInput.trigger,
                stage: currentStage,
                outcome: "sent",
                delivery_mode: runInput.dryRun ? "simulated" : "real",
                has_provider_message_id: Boolean(sendResult.providerMessageId),
              }
            );

            return buildResult({
              outcome: "sent",
              run,
              delivery,
              snapshot,
              candidates,
              selectedCandidates,
              payloads,
              skipReasonCodes: [],
            });
          }

          throw new Error(
            `Delivery sender returned unsupported status ${sendResult.status}.`
          );
        } catch (error) {
          const normalizedFailureMeta =
            error instanceof NotificationDeliverySendError
              ? buildNormalizedFailureMeta(error)
              : undefined;

          if (error instanceof NotificationDeliverySendError) {
            logNormalizedDeliveryFailure({
              log: deps.log,
              input: runInput,
              runId: requireRun(run).id,
              deliveryId: requireDelivery(delivery).id,
              error,
              stage: currentStage,
            });
          }

          delivery = await persistOrThrow(
            WEEKLY_DIGEST_STAGE.markDeliveryFailed,
            {
              entityType: "delivery",
              entityId: requireDelivery(delivery).id,
              operation: () =>
                deps.deliveryRepository.markFailed({
                  id: requireDelivery(delivery).id,
                  error:
                    error instanceof NotificationDeliverySendError
                      ? error.message
                      : summarizeError(error),
                  meta: {
                    stage: currentStage,
                    ...(normalizedFailureMeta ?? {}),
                  },
                  incrementAttemptCount: true,
                }),
            }
          );
          run = await persistOrThrow(WEEKLY_DIGEST_STAGE.markRunFailed, {
            entityType: "run",
            entityId: requireRun(run).id,
            operation: () =>
              deps.runRepository.markFailed({
                id: requireRun(run).id,
                error: summarizeError(error),
                meta: {
                  stage: currentStage,
                },
              }),
          });
          throw error;
        }
      } catch (error) {
        const failureStage =
          error instanceof PersistenceError ? error.stage : currentStage;

        if (
          !(error instanceof PersistenceError) &&
          run?.status === "PROCESSING"
        ) {
          run = await persistOrThrow(WEEKLY_DIGEST_STAGE.markRunFailed, {
            entityType: "run",
            entityId: requireRun(run).id,
            operation: () =>
              deps.runRepository.markFailed({
                id: requireRun(run).id,
                error: summarizeError(error),
                meta: {
                  stage: failureStage,
                },
              }),
          });
        }

        logEvent(deps.log, runInput, {
          event: "notification_run_failed",
          stage: failureStage,
          notificationRunId: run?.id ?? null,
          notificationDeliveryId: delivery?.id ?? null,
          error: summarizeError(error),
          errorClass: getObservabilityErrorClass(error),
          outcome: "failed",
        });

        throw error;
      }
    },
  };

  try {
    return await engine.run(input);
  } catch (error) {
    const capturedRun = run as PersistedNotificationRun | null;
    const capturedDelivery = delivery as PersistedNotificationDelivery | null;
    const failureStage =
      error instanceof PersistenceError ? error.stage : currentStage;

    deps.captureException?.(error, {
      stage: failureStage,
      notificationKind: WEEKLY_DIGEST_NOTIFICATION_KIND,
      channel: capturedDelivery ? capturedDelivery.channel : WHATSAPP_CHANNEL,
      trigger: input.trigger,
      periodKey: input.idempotency.periodKey,
      runRef: hashNotificationRef(input.idempotency.runId),
      notificationRunRef: capturedRun
        ? hashNotificationRef(capturedRun.id)
        : null,
      notificationDeliveryRef: capturedDelivery
        ? hashNotificationRef(capturedDelivery.id)
        : null,
      dryRun: input.dryRun,
    });
    deps.captureAnalytics?.(
      "notifications_weekly_digest_runtime_outcome_recorded",
      {
        trigger: input.trigger,
        stage: failureStage,
        outcome: "failed",
        delivery_mode: input.dryRun ? "simulated" : "real",
        error_class: getObservabilityErrorClass(error),
      }
    );

    throw error;
  }
}
