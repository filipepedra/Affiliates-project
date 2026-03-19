/** @jest-environment node */

import type {
  InsightCandidate,
  NotificationPayload,
  NotificationRunInput,
  NotificationSnapshot,
} from "../contracts";
import type { ResolveUserPhoneOutput } from "../phone-resolver";
import type {
  NotificationDeliveryRepositoryPort,
  NotificationRunRepositoryPort,
  PersistedNotificationDelivery,
  PersistedNotificationRun,
} from "../ports";
import { hashNotificationRef } from "../observability";
import { NotificationDeliverySendError } from "../ports";
import { runWeeklyDigestForUser } from "./run-weekly-digest";

type CreateProcessingRunParams = Parameters<
  NotificationRunRepositoryPort["createProcessingRun"]
>[0];
type CompleteRunParams = Parameters<
  NotificationRunRepositoryPort["markCompleted"]
>[0];
type FailRunParams = Parameters<NotificationRunRepositoryPort["markFailed"]>[0];
type CreatePendingDeliveryParams = Parameters<
  NotificationDeliveryRepositoryPort["createPendingDelivery"]
>[0];
type QueueDeliveryParams = Parameters<
  NotificationDeliveryRepositoryPort["markQueued"]
>[0];
type SendDeliveryParams = Parameters<
  NotificationDeliveryRepositoryPort["markSent"]
>[0];
type SkipDeliveryParams = Parameters<
  NotificationDeliveryRepositoryPort["markSkipped"]
>[0];
type FailDeliveryParams = Parameters<
  NotificationDeliveryRepositoryPort["markFailed"]
>[0];

function buildInput(
  overrides: Partial<NotificationRunInput> = {}
): NotificationRunInput {
  return {
    userId: "user-1",
    trigger: "manual",
    dryRun: false,
    maxNotifications: 1,
    period: {
      kind: "calendar_week",
      startAt: "2026-02-22T03:00:00.000Z",
      endAt: "2026-03-01T02:59:59.999Z",
    },
    idempotency: {
      runId: "run-idempotency-1",
      idempotencyKey: "notif:user-1:2026-W09",
      periodKey: "2026-W09",
    },
    ...overrides,
  };
}

function buildSnapshot(): NotificationSnapshot {
  return {
    userId: "user-1",
    period: {
      kind: "calendar_week",
      startAt: "2026-02-22T03:00:00.000Z",
      endAt: "2026-03-01T02:59:59.999Z",
      weekDefinition: "monday_to_sunday",
    },
    generatedAt: "2026-03-01T03:05:00.000Z",
    schemaVersion: "1",
    income: {
      status: "available",
      summaryMetrics: [],
    },
    expenses: {
      status: "available",
      summaryMetrics: [],
    },
  };
}

function buildCandidate(
  overrides: Partial<InsightCandidate> = {}
): InsightCandidate {
  return {
    id: "candidate-1",
    notificationKind: "weekly_digest",
    tags: ["weekly_digest", "cashflow", "calendar_week"],
    theme: "cashflow",
    period: {
      kind: "calendar_week",
      startAt: "2026-02-22T03:00:00.000Z",
      endAt: "2026-03-01T02:59:59.999Z",
    },
    score: {
      relevance: 0.8,
      confidence: 0.9,
      priority: 0.7,
      total: 0.8,
    },
    priority: 70,
    confidence: 0.9,
    reasoningSummary: "digest",
    evidence: [],
    eligible: true,
    contentBrief: {
      headlineAngle: "weekly_digest_cashflow_focus",
      keyFacts: ["income_cents=100"],
      suggestedHighlights: [{ id: "weekly_digest_primary", text: "Resumo" }],
    },
    ...overrides,
  };
}

function buildPayload(
  overrides: Partial<NotificationPayload> = {}
): NotificationPayload {
  return {
    id: "payload-1",
    notificationKind: "weekly_digest",
    period: {
      kind: "calendar_week",
      startAt: "2026-02-22T03:00:00.000Z",
      endAt: "2026-03-01T02:59:59.999Z",
    },
    content: {
      title: "Resumo semanal",
      summary: "Tudo certo",
      highlights: [{ id: "weekly_digest_primary", text: "Resumo" }],
      locale: "pt-BR",
    },
    metadata: {
      priority: 70,
      candidateId: "candidate-1",
      dedupeKey: "weekly_digest:whatsapp:user-1:2026-W09",
      idempotencyKey: "notif:user-1:2026-W09",
      tags: ["weekly_digest"],
    },
    ...overrides,
  };
}

function buildRun(
  overrides: Partial<PersistedNotificationRun> = {}
): PersistedNotificationRun {
  return {
    id: "run-1",
    userId: "user-1",
    status: "PROCESSING",
    triggerSource: "manual",
    notificationType: "weekly_digest",
    periodKey: "2026-W09",
    dedupeKey: "notif:user-1:2026-W09",
    meta: {
      dryRun: false,
      maxNotifications: 1,
      runId: "run-idempotency-1",
    },
    error: null,
    startedAt: "2026-03-01T03:10:00.000Z",
    finishedAt: null,
    createdAt: "2026-03-01T03:10:00.000Z",
    updatedAt: "2026-03-01T03:10:00.000Z",
    ...overrides,
  };
}

function buildDelivery(
  overrides: Partial<PersistedNotificationDelivery> = {}
): PersistedNotificationDelivery {
  return {
    id: "delivery-1",
    notificationRunId: "run-1",
    userId: "user-1",
    channel: "WHATSAPP",
    status: "PENDING",
    dedupeKey: "weekly_digest:whatsapp:user-1:2026-W09",
    periodKey: "2026-W09",
    destination: "+5511999999999",
    attemptCount: 0,
    providerMessageId: null,
    error: null,
    meta: {
      notificationKind: "weekly_digest",
      periodKey: "2026-W09",
      dryRun: false,
    },
    queuedAt: null,
    sentAt: null,
    failedAt: null,
    createdAt: "2026-03-01T03:11:00.000Z",
    updatedAt: "2026-03-01T03:11:00.000Z",
    ...overrides,
  };
}

function buildDeliverySendError(params: {
  message: string;
  failureClass: "retryable" | "terminal";
  reasonCode: string;
  httpStatus?: number;
  providerCode?: string;
  providerSubcode?: string;
  providerTraceId?: string;
  retryAfterSeconds?: number;
}): NotificationDeliverySendError {
  return new NotificationDeliverySendError({
    message: params.message,
    normalizedError: {
      provider: "meta_cloud_api",
      failureClass: params.failureClass,
      reasonCode: params.reasonCode,
      httpStatus: params.httpStatus,
      providerCode: params.providerCode,
      providerSubcode: params.providerSubcode,
      providerTraceId: params.providerTraceId,
      retryAfterSeconds: params.retryAfterSeconds,
    },
  });
}

function mergeMeta(
  current: Record<string, unknown>,
  next?: Record<string, unknown>
) {
  return {
    ...current,
    ...(next ?? {}),
  };
}

function createDeps(overrides?: {
  input?: NotificationRunInput;
  candidates?: InsightCandidate[];
  payloads?: NotificationPayload[];
  policyDecision?: {
    allowed: boolean;
    reasons: string[];
    channel: "WHATSAPP";
    facts: Record<string, unknown>;
    matchedHistory?: Record<string, unknown>;
  };
  snapshotError?: Error;
  generatorError?: Error;
  phoneError?: Error;
  payloadRendererError?: Error;
  senderError?: Error;
  senderResult?: {
    status: "queued" | "sent";
    providerMessageId?: string | null;
    meta?: Record<string, unknown>;
  };
}) {
  const input = overrides?.input ?? buildInput();
  const callOrder: string[] = [];
  const state = {
    run: null as PersistedNotificationRun | null,
    delivery: null as PersistedNotificationDelivery | null,
  };

  const snapshotBuilder = {
    buildSnapshot: jest.fn(async () => {
      callOrder.push("snapshotBuilder.buildSnapshot");

      if (overrides?.snapshotError) {
        throw overrides.snapshotError;
      }

      return buildSnapshot();
    }),
  };

  const insightGenerator = {
    generateCandidates: jest.fn(async () => {
      callOrder.push("insightGenerator.generateCandidates");

      if (overrides?.generatorError) {
        throw overrides.generatorError;
      }

      return overrides?.candidates ?? [buildCandidate()];
    }),
  };

  const payloadRenderer = {
    renderPayloads: jest.fn(async () => {
      callOrder.push("payloadRenderer.renderPayloads");

      if (overrides?.payloadRendererError) {
        throw overrides.payloadRendererError;
      }

      return overrides?.payloads ?? [buildPayload()];
    }),
  };

  const runRepository = {
    createProcessingRun: jest.fn(async (params: CreateProcessingRunParams) => {
      callOrder.push("runRepository.createProcessingRun");
      state.run = buildRun({
        userId: params.userId,
        triggerSource: params.triggerSource,
        periodKey: params.periodKey,
        dedupeKey: params.dedupeKey,
        meta: params.meta ?? {},
      });
      return state.run;
    }),
    markCompleted: jest.fn(async (params: CompleteRunParams) => {
      callOrder.push("runRepository.markCompleted");
      state.run = buildRun({
        ...(state.run ?? {}),
        status: "COMPLETED",
        meta: mergeMeta(
          (state.run?.meta ?? {}) as Record<string, unknown>,
          params.meta
        ),
        error: params.error === undefined ? null : params.error,
        finishedAt: "2026-03-01T03:20:00.000Z",
      });
      return state.run;
    }),
    markFailed: jest.fn(async (params: FailRunParams) => {
      callOrder.push("runRepository.markFailed");
      state.run = buildRun({
        ...(state.run ?? {}),
        status: "FAILED",
        meta: mergeMeta(
          (state.run?.meta ?? {}) as Record<string, unknown>,
          params.meta
        ),
        error: params.error,
        finishedAt: "2026-03-01T03:21:00.000Z",
      });
      return state.run;
    }),
  };

  const deliveryRepository = {
    createPendingDelivery: jest.fn(
      async (params: CreatePendingDeliveryParams) => {
        callOrder.push("deliveryRepository.createPendingDelivery");
        state.delivery = buildDelivery({
          notificationRunId: params.notificationRunId,
          userId: params.userId,
          channel: params.channel,
          dedupeKey: params.dedupeKey,
          periodKey: params.periodKey,
          destination: params.destination,
          meta: params.meta ?? {},
        });
        return state.delivery;
      }
    ),
    markQueued: jest.fn(async (params: QueueDeliveryParams) => {
      callOrder.push("deliveryRepository.markQueued");
      state.delivery = buildDelivery({
        ...(state.delivery ?? {}),
        status: "QUEUED",
        attemptCount:
          ((state.delivery?.attemptCount as number | undefined) ?? 0) + 1,
        providerMessageId: params.providerMessageId ?? null,
        meta: mergeMeta(
          (state.delivery?.meta ?? {}) as Record<string, unknown>,
          params.meta
        ),
        queuedAt: "2026-03-01T03:15:00.000Z",
      });
      return state.delivery;
    }),
    markSent: jest.fn(async (params: SendDeliveryParams) => {
      callOrder.push("deliveryRepository.markSent");
      state.delivery = buildDelivery({
        ...(state.delivery ?? {}),
        status: "SENT",
        attemptCount:
          ((state.delivery?.attemptCount as number | undefined) ?? 0) + 1,
        providerMessageId: params.providerMessageId ?? null,
        meta: mergeMeta(
          (state.delivery?.meta ?? {}) as Record<string, unknown>,
          params.meta
        ),
        sentAt: "2026-03-01T03:16:00.000Z",
      });
      return state.delivery;
    }),
    markSkipped: jest.fn(async (params: SkipDeliveryParams) => {
      callOrder.push("deliveryRepository.markSkipped");
      state.delivery = buildDelivery({
        ...(state.delivery ?? {}),
        status: "SKIPPED",
        meta: {
          ...mergeMeta(
            (state.delivery?.meta ?? {}) as Record<string, unknown>,
            params.meta
          ),
          skipReasonCodes: params.skipReasonCodes,
        },
      });
      return state.delivery;
    }),
    markFailed: jest.fn(async (params: FailDeliveryParams) => {
      callOrder.push("deliveryRepository.markFailed");
      state.delivery = buildDelivery({
        ...(state.delivery ?? {}),
        status: "FAILED",
        attemptCount:
          ((state.delivery?.attemptCount as number | undefined) ?? 0) +
          (params.incrementAttemptCount ? 1 : 0),
        meta: mergeMeta(
          (state.delivery?.meta ?? {}) as Record<string, unknown>,
          params.meta
        ),
        error: params.error,
        failedAt: "2026-03-01T03:17:00.000Z",
      });
      return state.delivery;
    }),
  };

  const resolvePhone = jest.fn(async (): Promise<ResolveUserPhoneOutput> => {
    callOrder.push("resolvePhone");

    if (overrides?.phoneError) {
      throw overrides.phoneError;
    }

    return {
      phoneE164: "+5511999999999",
      source: "clerk" as const,
      status: "resolved" as const,
      reasons: ["PHONE_RESOLVED_FROM_CLERK"],
      consentState: "opted_in" as const,
    };
  });

  const evaluatePolicy = jest.fn(async () => {
    callOrder.push("evaluatePolicy");
    return (
      overrides?.policyDecision ?? {
        allowed: true,
        reasons: [],
        channel: "WHATSAPP" as const,
        facts: {
          periodKey: input.idempotency.periodKey,
        },
      }
    );
  });

  const deliverySender = {
    send: jest.fn(async () => {
      callOrder.push("deliverySender.send");

      if (overrides?.senderError) {
        throw overrides.senderError;
      }

      return (
        overrides?.senderResult ?? {
          status: "queued" as const,
          providerMessageId: "provider-1",
          meta: undefined,
        }
      );
    }),
  };

  const captureException = jest.fn();
  const captureAnalytics = jest.fn();
  const log = jest.fn();

  return {
    input,
    deps: {
      snapshotBuilder,
      insightGenerator,
      payloadRenderer,
      runRepository,
      deliveryRepository,
      deliverySender,
      resolvePhone,
      evaluatePolicy,
      captureException,
      captureAnalytics,
      log,
    },
    callOrder,
    state,
    payloadRenderer,
    deliverySender,
    resolvePhone,
    evaluatePolicy,
    runRepository,
    deliveryRepository,
    captureException,
    captureAnalytics,
    log,
  };
}

describe("runWeeklyDigestForUser", () => {
  it("blocked: completes the run and skips delivery when policy denies", async () => {
    const setup = createDeps({
      policyDecision: {
        allowed: false,
        reasons: ["WHATSAPP_OPT_IN_REQUIRED"],
        channel: "WHATSAPP",
        facts: {
          periodKey: "2026-W09",
          snapshotSufficient: true,
        },
      },
    });

    const result = await runWeeklyDigestForUser(setup.input, setup.deps);

    expect(result.outcome).toBe("skipped");
    expect(result.run.status).toBe("COMPLETED");
    expect(result.delivery?.status).toBe("SKIPPED");
    expect(result.skipReasonCodes).toEqual(["WHATSAPP_OPT_IN_REQUIRED"]);
    expect(setup.captureAnalytics).toHaveBeenCalledWith(
      "notifications_weekly_digest_runtime_outcome_recorded",
      expect.objectContaining({
        delivery_mode: "real",
        outcome: "skipped",
        stage: "skip_policy_blocked",
        trigger: "manual",
      })
    );
    expect(setup.deliverySender.send).not.toHaveBeenCalled();
    expect(setup.callOrder).toEqual([
      "runRepository.createProcessingRun",
      "snapshotBuilder.buildSnapshot",
      "insightGenerator.generateCandidates",
      "resolvePhone",
      "evaluatePolicy",
      "deliveryRepository.createPendingDelivery",
      "deliveryRepository.markSkipped",
      "runRepository.markCompleted",
    ]);
  });

  it("no_signal: completes the run and skips delivery when the candidate is ineligible", async () => {
    const setup = createDeps({
      candidates: [
        buildCandidate({
          eligible: false,
          suppressionReasons: ["NO_MEANINGFUL_SIGNAL"],
        }),
      ],
    });

    const result = await runWeeklyDigestForUser(setup.input, setup.deps);

    expect(result.outcome).toBe("skipped");
    expect(result.run.status).toBe("COMPLETED");
    expect(result.delivery?.status).toBe("SKIPPED");
    expect(result.skipReasonCodes).toEqual(["NO_MEANINGFUL_SIGNAL"]);
    expect(setup.resolvePhone).not.toHaveBeenCalled();
    expect(setup.evaluatePolicy).not.toHaveBeenCalled();
    expect(setup.payloadRenderer.renderPayloads).not.toHaveBeenCalled();
    expect(setup.deliverySender.send).not.toHaveBeenCalled();
    expect(setup.callOrder).toEqual([
      "runRepository.createProcessingRun",
      "snapshotBuilder.buildSnapshot",
      "insightGenerator.generateCandidates",
      "deliveryRepository.createPendingDelivery",
      "deliveryRepository.markSkipped",
      "runRepository.markCompleted",
    ]);
  });

  it("dry_run: renders payloads, does not send, and marks delivery skipped with DRY_RUN", async () => {
    const setup = createDeps({
      input: buildInput({
        dryRun: true,
      }),
      policyDecision: {
        allowed: false,
        reasons: ["WHATSAPP_OPT_IN_REQUIRED"],
        channel: "WHATSAPP",
        facts: {
          periodKey: "2026-W09",
        },
      },
    });

    const result = await runWeeklyDigestForUser(setup.input, setup.deps);

    expect(result.outcome).toBe("skipped");
    expect(result.payloads).toHaveLength(1);
    expect(result.delivery?.status).toBe("SKIPPED");
    expect(result.skipReasonCodes).toEqual([
      "DRY_RUN",
      "WHATSAPP_OPT_IN_REQUIRED",
    ]);
    expect(setup.captureAnalytics).toHaveBeenCalledWith(
      "notifications_weekly_digest_runtime_outcome_recorded",
      expect.objectContaining({
        delivery_mode: "simulated",
        outcome: "skipped",
        stage: "skip_dry_run",
        trigger: "manual",
      })
    );
    expect(setup.deliverySender.send).not.toHaveBeenCalled();
    expect(setup.callOrder).toEqual([
      "runRepository.createProcessingRun",
      "snapshotBuilder.buildSnapshot",
      "insightGenerator.generateCandidates",
      "resolvePhone",
      "evaluatePolicy",
      "deliveryRepository.createPendingDelivery",
      "payloadRenderer.renderPayloads",
      "deliveryRepository.markSkipped",
      "runRepository.markCompleted",
    ]);
  });

  it("queued: completes the run and marks delivery QUEUED when the sender returns queued", async () => {
    const setup = createDeps({
      senderResult: {
        status: "queued",
        providerMessageId: "provider-queued",
      },
    });

    const result = await runWeeklyDigestForUser(setup.input, setup.deps);

    expect(result.outcome).toBe("queued");
    expect(result.run.status).toBe("COMPLETED");
    expect(result.delivery?.status).toBe("QUEUED");
    expect(result.delivery?.providerMessageId).toBe("provider-queued");
    expect(setup.deliveryRepository.markQueued).toHaveBeenCalledTimes(1);
    expect(setup.captureAnalytics).toHaveBeenCalledWith(
      "notifications_weekly_digest_runtime_outcome_recorded",
      expect.objectContaining({
        delivery_mode: "real",
        has_provider_message_id: true,
        outcome: "queued",
        stage: "send_delivery",
        trigger: "manual",
      })
    );
    expect(setup.log.mock.calls[0]?.[0]).toMatchObject({
      event: "notification_run_created",
      userRef: expect.any(String),
    });
    const logEntries = setup.log.mock.calls.map(
      call => call[0] as Record<string, unknown>
    );
    expect(
      logEntries.every(
        entry => !Object.prototype.hasOwnProperty.call(entry, "userId")
      )
    ).toBe(true);
    expect(
      logEntries.every(
        entry =>
          !Object.prototype.hasOwnProperty.call(entry, "notificationRunId")
      )
    ).toBe(true);
    expect(
      logEntries.every(
        entry =>
          !Object.prototype.hasOwnProperty.call(entry, "notificationDeliveryId")
      )
    ).toBe(true);
    expect(
      logEntries.some(entry =>
        Object.prototype.hasOwnProperty.call(entry, "notificationRunRef")
      )
    ).toBe(true);
    expect(
      logEntries.some(entry =>
        Object.prototype.hasOwnProperty.call(entry, "notificationDeliveryRef")
      )
    ).toBe(true);
  });

  it("queued_meta_passthrough: merges provider metadata into markQueued", async () => {
    const setup = createDeps({
      senderResult: {
        status: "queued",
        providerMessageId: "provider-queued",
        meta: {
          provider: "meta_cloud_api",
          providerTemplateName: "weekly_digest_v1",
          providerLanguage: "pt_BR",
          providerRequestKey: "weekly_digest:whatsapp:user-1:2026-W09",
          providerTraceId: "trace-1",
        },
      },
    });

    const result = await runWeeklyDigestForUser(setup.input, setup.deps);

    expect(setup.deliveryRepository.markQueued).toHaveBeenCalledWith({
      id: "delivery-1",
      providerMessageId: "provider-queued",
      meta: {
        provider: "meta_cloud_api",
        providerTemplateName: "weekly_digest_v1",
        providerLanguage: "pt_BR",
        providerRequestKey: "weekly_digest:whatsapp:user-1:2026-W09",
        providerTraceId: "trace-1",
      },
    });
    expect(result.delivery?.meta).toMatchObject({
      notificationKind: "weekly_digest",
      periodKey: "2026-W09",
      dryRun: false,
      provider: "meta_cloud_api",
      providerTemplateName: "weekly_digest_v1",
      providerLanguage: "pt_BR",
      providerRequestKey: "weekly_digest:whatsapp:user-1:2026-W09",
      providerTraceId: "trace-1",
    });
    expect(
      setup.log.mock.calls.some(
        call =>
          call[0]?.event === "notification_delivery_queued" &&
          call[0]?.provider === "meta_cloud_api" &&
          call[0]?.providerMessageId === "provider-queued" &&
          call[0]?.providerTraceId === "trace-1"
      )
    ).toBe(true);
  });

  it("render_fail: fails the run and delivery after a payload renderer exception", async () => {
    const setup = createDeps({
      payloadRendererError: new Error("render exploded"),
    });

    await expect(
      runWeeklyDigestForUser(setup.input, setup.deps)
    ).rejects.toThrow("render exploded");

    expect(setup.state.run?.status).toBe("FAILED");
    expect(setup.state.delivery?.status).toBe("FAILED");
    expect(setup.deliveryRepository.markFailed).toHaveBeenCalledWith({
      id: "delivery-1",
      error: "render exploded",
      meta: {
        stage: "render_payloads",
      },
    });
    expect(setup.runRepository.markFailed).toHaveBeenCalledWith({
      id: "run-1",
      error: "render exploded",
      meta: {
        stage: "render_payloads",
      },
    });
    expect(setup.captureException).toHaveBeenCalledTimes(1);
    expect(setup.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        runRef: hashNotificationRef("run-idempotency-1"),
        notificationRunRef: hashNotificationRef("run-1"),
        notificationDeliveryRef: hashNotificationRef("delivery-1"),
      })
    );
    const captureContext = setup.captureException.mock.calls[0]?.[1] as
      | Record<string, unknown>
      | undefined;
    expect(captureContext).toBeDefined();
    expect(captureContext).not.toHaveProperty("runId");
    expect(captureContext).not.toHaveProperty("notificationRunId");
    expect(captureContext).not.toHaveProperty("notificationDeliveryId");
    expect(setup.captureAnalytics).toHaveBeenCalledWith(
      "notifications_weekly_digest_runtime_outcome_recorded",
      expect.objectContaining({
        delivery_mode: "real",
        error_class: "Error",
        outcome: "failed",
        stage: "render_payloads",
        trigger: "manual",
      })
    );
  });

  it.each([
    {
      description: "the renderer returns no payloads",
      payloads: () => [] as NotificationPayload[],
      message: "Payload renderer returned no payloads.",
    },
    {
      description: "a payload notification kind is invalid",
      payloads: () => [
        buildPayload({
          notificationKind: "monthly_summary",
        }),
      ],
      message: "invalid notificationKind",
    },
    {
      description: "a payload idempotency key is invalid",
      payloads: () => [
        buildPayload({
          metadata: {
            ...buildPayload().metadata,
            idempotencyKey: "notif:user-1:wrong",
          },
        }),
      ],
      message: "invalid idempotencyKey",
    },
    {
      description: "a payload title is empty",
      payloads: () => [
        buildPayload({
          content: {
            ...buildPayload().content,
            title: "",
          },
        }),
      ],
      message: "missing a title",
    },
    {
      description: "a payload locale is empty",
      payloads: () => [
        buildPayload({
          content: {
            ...buildPayload().content,
            locale: "",
          },
        }),
      ],
      message: "missing a locale",
    },
  ])(
    "render_fail: marks the run and delivery failed when $description",
    async ({ payloads, message }) => {
      const setup = createDeps({
        payloads: payloads(),
      });

      await expect(
        runWeeklyDigestForUser(setup.input, setup.deps)
      ).rejects.toThrow(message);

      expect(setup.state.run?.status).toBe("FAILED");
      expect(setup.state.delivery?.status).toBe("FAILED");
      expect(setup.deliverySender.send).not.toHaveBeenCalled();
      expect(setup.deliveryRepository.markFailed).toHaveBeenCalledWith({
        id: "delivery-1",
        error: expect.stringContaining(message),
        meta: {
          stage: "render_payloads",
        },
      });
    }
  );

  it("delivery_fail: fails the run and delivery after the sender throws", async () => {
    const setup = createDeps({
      senderError: new Error("provider failed"),
    });

    await expect(
      runWeeklyDigestForUser(setup.input, setup.deps)
    ).rejects.toThrow("provider failed");

    expect(setup.state.run?.status).toBe("FAILED");
    expect(setup.state.delivery?.status).toBe("FAILED");
    expect(setup.deliveryRepository.markFailed).toHaveBeenCalledWith({
      id: "delivery-1",
      error: "provider failed",
      meta: {
        stage: "send_delivery",
      },
      incrementAttemptCount: true,
    });
    expect(setup.callOrder).toEqual([
      "runRepository.createProcessingRun",
      "snapshotBuilder.buildSnapshot",
      "insightGenerator.generateCandidates",
      "resolvePhone",
      "evaluatePolicy",
      "deliveryRepository.createPendingDelivery",
      "payloadRenderer.renderPayloads",
      "deliverySender.send",
      "deliveryRepository.markFailed",
      "runRepository.markFailed",
    ]);
  });

  it("create_run_persistence_error: captures create_run persistence failures without double-marking", async () => {
    const setup = createDeps();
    (
      setup.runRepository.createProcessingRun as jest.Mock
    ).mockRejectedValueOnce(new Error("db unavailable"));

    await expect(
      runWeeklyDigestForUser(setup.input, setup.deps)
    ).rejects.toThrow("Persistence failed during create_run for run");

    expect(setup.runRepository.markFailed).not.toHaveBeenCalled();
    expect(setup.captureException).toHaveBeenCalledTimes(1);
    expect(setup.captureException.mock.calls[0]?.[1]).toMatchObject({
      stage: "create_run",
      runRef: hashNotificationRef("run-idempotency-1"),
      notificationRunRef: null,
      notificationDeliveryRef: null,
    });
  });

  it("create_pending_delivery_persistence_error: captures persistence failure before send_delivery fallback", async () => {
    const setup = createDeps();
    (
      setup.deliveryRepository.createPendingDelivery as jest.Mock
    ).mockRejectedValueOnce(new Error("cannot persist pending delivery"));

    await expect(
      runWeeklyDigestForUser(setup.input, setup.deps)
    ).rejects.toThrow(
      "Persistence failed during create_pending_delivery for delivery"
    );

    expect(setup.deliverySender.send).not.toHaveBeenCalled();
    expect(setup.runRepository.markFailed).not.toHaveBeenCalled();
    expect(setup.captureException).toHaveBeenCalledTimes(1);
    expect(setup.captureException.mock.calls[0]?.[1]).toMatchObject({
      stage: "create_pending_delivery",
      runRef: hashNotificationRef("run-idempotency-1"),
      notificationRunRef: hashNotificationRef("run-1"),
      notificationDeliveryRef: null,
    });
  });

  it("delivery_fail_retryable: persists normalized retryable provider metadata", async () => {
    const setup = createDeps({
      senderError: buildDeliverySendError({
        message: "WhatsApp provider rate limited delivery request",
        failureClass: "retryable",
        reasonCode: "rate_limited",
        httpStatus: 429,
        providerTraceId: "trace-rate-limit",
        retryAfterSeconds: 30,
      }),
    });

    await expect(
      runWeeklyDigestForUser(setup.input, setup.deps)
    ).rejects.toThrow("WhatsApp provider rate limited delivery request");

    expect(setup.deliveryRepository.markFailed).toHaveBeenCalledWith({
      id: "delivery-1",
      error: "WhatsApp provider rate limited delivery request",
      meta: {
        stage: "send_delivery",
        provider: "meta_cloud_api",
        failureClass: "retryable",
        providerReasonCode: "rate_limited",
        providerHttpStatus: 429,
        providerTraceId: "trace-rate-limit",
        retryAfterSeconds: 30,
      },
      incrementAttemptCount: true,
    });
    expect(
      setup.log.mock.calls.some(
        call =>
          call[0]?.event === "notification_delivery_provider_failed" &&
          call[0]?.level === "warn" &&
          call[0]?.failureClass === "retryable" &&
          call[0]?.providerReasonCode === "rate_limited" &&
          call[0]?.providerHttpStatus === 429
      )
    ).toBe(true);
    expect(
      JSON.stringify(
        (setup.deliveryRepository.markFailed as jest.Mock).mock.calls[0]?.[0]
      )
    ).not.toContain("+5511999999999");
  });

  it("delivery_fail_terminal: persists normalized terminal provider metadata", async () => {
    const setup = createDeps({
      senderError: buildDeliverySendError({
        message: "WhatsApp provider rejected delivery credentials",
        failureClass: "terminal",
        reasonCode: "auth_or_configuration_error",
        httpStatus: 401,
        providerCode: "190",
        providerSubcode: "33",
        providerTraceId: "trace-auth",
      }),
    });

    await expect(
      runWeeklyDigestForUser(setup.input, setup.deps)
    ).rejects.toThrow("WhatsApp provider rejected delivery credentials");

    expect(setup.deliveryRepository.markFailed).toHaveBeenCalledWith({
      id: "delivery-1",
      error: "WhatsApp provider rejected delivery credentials",
      meta: {
        stage: "send_delivery",
        provider: "meta_cloud_api",
        failureClass: "terminal",
        providerReasonCode: "auth_or_configuration_error",
        providerHttpStatus: 401,
        providerCode: "190",
        providerSubcode: "33",
        providerTraceId: "trace-auth",
      },
      incrementAttemptCount: true,
    });
    expect(
      setup.log.mock.calls.some(
        call =>
          call[0]?.event === "notification_delivery_provider_failed" &&
          call[0]?.level === "error" &&
          call[0]?.failureClass === "terminal" &&
          call[0]?.providerReasonCode === "auth_or_configuration_error" &&
          call[0]?.providerHttpStatus === 401
      )
    ).toBe(true);
    expect(
      JSON.stringify(
        (setup.deliveryRepository.markFailed as jest.Mock).mock.calls[0]?.[0]
      )
    ).not.toContain("+5511999999999");
  });

  it("build_snapshot_fail: marks the run failed before any delivery exists", async () => {
    const setup = createDeps({
      snapshotError: new Error("snapshot exploded"),
    });

    await expect(
      runWeeklyDigestForUser(setup.input, setup.deps)
    ).rejects.toThrow("snapshot exploded");

    expect(setup.state.run?.status).toBe("FAILED");
    expect(setup.state.delivery).toBeNull();
    expect(setup.runRepository.markFailed).toHaveBeenCalledWith({
      id: "run-1",
      error: "snapshot exploded",
      meta: {
        stage: "build_snapshot",
      },
    });
    expect(setup.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.not.objectContaining({
        userId: expect.anything(),
      })
    );
  });

  it("generate_candidates_fail: marks the run failed before phone resolution", async () => {
    const setup = createDeps({
      generatorError: new Error("generator exploded"),
    });

    await expect(
      runWeeklyDigestForUser(setup.input, setup.deps)
    ).rejects.toThrow("generator exploded");

    expect(setup.state.run?.status).toBe("FAILED");
    expect(setup.state.delivery).toBeNull();
    expect(setup.resolvePhone).not.toHaveBeenCalled();
    expect(setup.runRepository.markFailed).toHaveBeenCalledWith({
      id: "run-1",
      error: "generator exploded",
      meta: {
        stage: "generate_candidates",
      },
    });
  });

  it("resolve_phone_fail: marks the run failed when phone resolution throws", async () => {
    const setup = createDeps({
      phoneError: new Error("phone exploded"),
    });

    await expect(
      runWeeklyDigestForUser(setup.input, setup.deps)
    ).rejects.toThrow("phone exploded");

    expect(setup.state.run?.status).toBe("FAILED");
    expect(setup.state.delivery).toBeNull();
    expect(setup.evaluatePolicy).not.toHaveBeenCalled();
    expect(setup.runRepository.markFailed).toHaveBeenCalledWith({
      id: "run-1",
      error: "phone exploded",
      meta: {
        stage: "resolve_phone",
      },
    });
  });

  it("sent: completes the run and marks delivery SENT when the sender returns sent", async () => {
    const setup = createDeps({
      senderResult: {
        status: "sent",
        providerMessageId: "provider-sent",
      },
    });

    const result = await runWeeklyDigestForUser(setup.input, setup.deps);

    expect(result.outcome).toBe("sent");
    expect(result.run.status).toBe("COMPLETED");
    expect(result.delivery?.status).toBe("SENT");
    expect(result.delivery?.providerMessageId).toBe("provider-sent");
    expect(result.skipReasonCodes).toEqual([]);
    expect(setup.callOrder).toEqual([
      "runRepository.createProcessingRun",
      "snapshotBuilder.buildSnapshot",
      "insightGenerator.generateCandidates",
      "resolvePhone",
      "evaluatePolicy",
      "deliveryRepository.createPendingDelivery",
      "payloadRenderer.renderPayloads",
      "deliverySender.send",
      "deliveryRepository.markSent",
      "runRepository.markCompleted",
    ]);
  });

  it("multiple_candidates_invariant: fails before delivery when more than one weekly_digest candidate survives selection", async () => {
    const setup = createDeps({
      input: buildInput({
        maxNotifications: 2,
      }),
      candidates: [
        buildCandidate({
          id: "candidate-a",
          priority: 90,
          confidence: 0.9,
        }),
        buildCandidate({
          id: "candidate-b",
          priority: 80,
          confidence: 0.8,
        }),
      ],
    });

    await expect(
      runWeeklyDigestForUser(setup.input, setup.deps)
    ).rejects.toThrow("cannot persist multiple weekly_digest candidates");

    expect(setup.state.run?.status).toBe("FAILED");
    expect(setup.state.delivery).toBeNull();
    expect(
      setup.deliveryRepository.createPendingDelivery
    ).not.toHaveBeenCalled();
    expect(setup.runRepository.markFailed).toHaveBeenCalledWith({
      id: "run-1",
      error:
        "Weekly digest runtime cannot persist multiple weekly_digest candidates in one run.",
      meta: {
        stage: "generate_candidates",
      },
    });
  });
});
