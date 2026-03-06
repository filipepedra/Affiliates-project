/** @jest-environment node */

import { ConsentStatus } from "@prisma/client";
import type {
  NotificationDeliverySenderPort,
  NotificationRunInput,
  NotificationRuntimeOutcome,
  NotificationsEngineRunResult,
  PersistedNotificationDelivery,
  PersistedNotificationRun,
} from "@/lib/notifications";
import {
  computeLastClosedWeeklyDigestPeriod,
  createSimulatedWeeklyDigestSender,
  fetchWeeklyDigestAudienceUserIds,
  runWeeklyDigestScheduler,
} from "../weekly-digest-scheduler";

function buildRunRecord(input: NotificationRunInput): PersistedNotificationRun {
  return {
    id: `run:${input.userId}:${input.idempotency.runId}`,
    userId: input.userId,
    status: "COMPLETED",
    triggerSource: input.trigger,
    notificationType: "weekly_digest",
    periodKey: input.idempotency.periodKey,
    dedupeKey: input.idempotency.idempotencyKey,
    meta: {},
    error: null,
    startedAt: null,
    finishedAt: null,
    createdAt: new Date("2026-03-09T04:00:00.000Z").toISOString(),
    updatedAt: new Date("2026-03-09T04:00:00.000Z").toISOString(),
  };
}

function buildDeliveryRecord(
  input: NotificationRunInput
): PersistedNotificationDelivery {
  return {
    id: `delivery:${input.userId}:${input.idempotency.runId}`,
    notificationRunId: `run:${input.userId}:${input.idempotency.runId}`,
    userId: input.userId,
    channel: "WHATSAPP",
    status: "PENDING",
    dedupeKey: `weekly_digest:whatsapp:${input.userId}:${input.idempotency.periodKey}`,
    periodKey: input.idempotency.periodKey,
    destination: "+5511999999999",
    attemptCount: 0,
    providerMessageId: null,
    error: null,
    meta: {},
    queuedAt: null,
    sentAt: null,
    failedAt: null,
    createdAt: new Date("2026-03-09T04:00:00.000Z").toISOString(),
    updatedAt: new Date("2026-03-09T04:00:00.000Z").toISOString(),
  };
}

function buildEngineResult(
  input: NotificationRunInput,
  outcome: NotificationRuntimeOutcome
): NotificationsEngineRunResult {
  return {
    notificationKind: "weekly_digest",
    outcome,
    run: buildRunRecord(input),
    delivery: null,
    snapshot: null,
    candidates: [],
    selectedCandidates: [],
    payloads: [],
    skipReasonCodes: outcome === "skipped" ? ["TEST_SKIP"] : [],
  };
}

function createSilentLogger() {
  return {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };
}

describe("weekly-digest-scheduler", () => {
  it("computes last closed Monday-Sunday period in Sao_Paulo", () => {
    const period = computeLastClosedWeeklyDigestPeriod(
      new Date("2026-03-09T04:00:00.000Z")
    );

    expect(period).toEqual(
      expect.objectContaining({
        weekDefinition: "monday_to_sunday",
        timezone: "America/Sao_Paulo",
        weekRef: "2026-03-02",
        startAt: "2026-03-02T00:00:00.000-03:00",
        endAt: "2026-03-08T23:59:59.999-03:00",
      })
    );
  });

  it("computes ISO periodKey correctly", () => {
    const period = computeLastClosedWeeklyDigestPeriod(
      new Date("2026-03-09T04:00:00.000Z")
    );

    expect(period.periodKey).toBe("2026-W10");
  });

  it("audience query uses authorized + valid consent and dedupes by user", async () => {
    const batchStartedAt = new Date("2026-03-09T04:00:00.000Z");
    const findMany = jest
      .fn()
      .mockResolvedValue([
        { userId: "user-1" },
        { userId: "user-1" },
        { userId: "user-2" },
      ]);

    const result = await fetchWeeklyDigestAudienceUserIds({
      batchStartedAt,
      prismaClient: {
        consent: {
          findMany,
        },
      } as never,
    });

    expect(findMany).toHaveBeenCalledWith({
      where: {
        status: ConsentStatus.AUTHORISED,
        OR: [
          { expirationDateTime: null },
          {
            expirationDateTime: {
              gte: batchStartedAt,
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
    expect(result).toEqual(["user-1", "user-2"]);
  });

  it("processes users with concurrency 10", async () => {
    const audience = Array.from({ length: 25 }, (_, index) => `u-${index}`);
    const logger = createSilentLogger();
    const captureMessage = jest.fn();
    const captureException = jest.fn();
    const now = jest
      .fn<Date, []>()
      .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
      .mockReturnValue(new Date("2026-03-09T04:00:02.000Z"));

    let inFlight = 0;
    let maxInFlight = 0;

    const runWeeklyDigestMock = jest.fn(
      async (
        input: NotificationRunInput
      ): Promise<NotificationsEngineRunResult> => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise(resolve => setTimeout(resolve, 8));
        inFlight -= 1;
        return buildEngineResult(input, "skipped");
      }
    );

    const summary = await runWeeklyDigestScheduler({
      now,
      captureMessage,
      captureException,
      logger,
      fetchAudienceUserIds: async () => audience,
      resolveDeliveryMode: () => "simulated",
      createDeliverySender: () =>
        ({
          send: jest.fn(),
        }) as unknown as NotificationDeliverySenderPort,
      createRuntimeDeps: () => ({}) as never,
      runWeeklyDigestForUser: runWeeklyDigestMock,
    });

    expect(maxInFlight).toBe(10);
    expect(summary.processed).toBe(25);
    expect(summary.failed).toBe(0);
  });

  it("retries each user up to 2 extra attempts", async () => {
    const logger = createSilentLogger();
    const now = jest
      .fn<Date, []>()
      .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
      .mockReturnValue(new Date("2026-03-09T04:00:03.000Z"));
    const seenRunIds: string[] = [];

    const runWeeklyDigestMock = jest.fn(
      async (
        input: NotificationRunInput
      ): Promise<NotificationsEngineRunResult> => {
        seenRunIds.push(input.idempotency.runId);
        if (runWeeklyDigestMock.mock.calls.length < 3) {
          throw new Error("transient failure");
        }
        return buildEngineResult(input, "skipped");
      }
    );

    const summary = await runWeeklyDigestScheduler({
      now,
      captureMessage: jest.fn(),
      captureException: jest.fn(),
      logger,
      fetchAudienceUserIds: async () => ["user-retry"],
      resolveDeliveryMode: () => "simulated",
      createDeliverySender: () =>
        ({
          send: jest.fn(),
        }) as unknown as NotificationDeliverySenderPort,
      createRuntimeDeps: () => ({}) as never,
      runWeeklyDigestForUser: runWeeklyDigestMock,
    });

    expect(runWeeklyDigestMock).toHaveBeenCalledTimes(3);
    expect(summary.failed).toBe(0);
    expect(summary.processed).toBe(1);
    expect(summary.skipped).toBe(1);
    expect(new Set(seenRunIds).size).toBe(3);
    expect(seenRunIds[0]).toContain("attempt-1");
    expect(seenRunIds[1]).toContain("attempt-2");
    expect(seenRunIds[2]).toContain("attempt-3");
  });

  it("continues batch processing after one user fails", async () => {
    const logger = createSilentLogger();
    const runWeeklyDigestMock = jest.fn(
      async (
        input: NotificationRunInput
      ): Promise<NotificationsEngineRunResult> => {
        if (input.userId === "user-fail") {
          throw new Error("terminal");
        }
        return buildEngineResult(input, "skipped");
      }
    );

    const summary = await runWeeklyDigestScheduler({
      now: jest
        .fn<Date, []>()
        .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
        .mockReturnValue(new Date("2026-03-09T04:00:01.000Z")),
      maxAttempts: 1,
      captureMessage: jest.fn(),
      captureException: jest.fn(),
      logger,
      fetchAudienceUserIds: async () => ["user-fail", "user-ok"],
      resolveDeliveryMode: () => "simulated",
      createDeliverySender: () =>
        ({
          send: jest.fn(),
        }) as unknown as NotificationDeliverySenderPort,
      createRuntimeDeps: () => ({}) as never,
      runWeeklyDigestForUser: runWeeklyDigestMock,
    });

    expect(summary.processed).toBe(2);
    expect(summary.failed).toBe(1);
    expect(summary.skipped).toBe(1);
  });

  it("maps queued outcome to sent in batch summary", async () => {
    const summary = await runWeeklyDigestScheduler({
      now: jest
        .fn<Date, []>()
        .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
        .mockReturnValue(new Date("2026-03-09T04:00:01.000Z")),
      captureMessage: jest.fn(),
      captureException: jest.fn(),
      logger: createSilentLogger(),
      fetchAudienceUserIds: async () => ["user-queued"],
      resolveDeliveryMode: () => "simulated",
      createDeliverySender: () =>
        ({
          send: jest.fn(),
        }) as unknown as NotificationDeliverySenderPort,
      createRuntimeDeps: () => ({}) as never,
      runWeeklyDigestForUser: async input => buildEngineResult(input, "queued"),
    });

    expect(summary.sent).toBe(1);
    expect(summary.skipped).toBe(0);
    expect(summary.failed).toBe(0);
  });

  it("non-production uses simulated sender and persists sent outcomes", async () => {
    const sendMetaRecords: Record<string, unknown>[] = [];
    const createDeliverySender = jest.fn((mode: "real" | "simulated") => {
      if (mode === "real") {
        throw new Error("real sender must not be selected in non-production");
      }
      return createSimulatedWeeklyDigestSender({
        info: jest.fn(),
      });
    });

    const runWeeklyDigestMock = jest.fn(
      async (
        input: NotificationRunInput,
        deps: {
          deliverySender: NotificationDeliverySenderPort;
        }
      ): Promise<NotificationsEngineRunResult> => {
        const sendResult = await deps.deliverySender.send({
          run: buildRunRecord(input),
          delivery: buildDeliveryRecord(input),
          payloads: [],
        });

        sendMetaRecords.push(sendResult.meta ?? {});

        return buildEngineResult(
          input,
          sendResult.status === "queued" ? "queued" : "sent"
        );
      }
    );

    const summary = await runWeeklyDigestScheduler({
      vercelEnv: "preview",
      now: jest
        .fn<Date, []>()
        .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
        .mockReturnValue(new Date("2026-03-09T04:00:01.000Z")),
      captureMessage: jest.fn(),
      captureException: jest.fn(),
      logger: createSilentLogger(),
      fetchAudienceUserIds: async () => ["user-simulated"],
      createDeliverySender,
      createRuntimeDeps: ({ deliverySender }) =>
        ({
          deliverySender,
        }) as never,
      runWeeklyDigestForUser: runWeeklyDigestMock,
    });

    expect(createDeliverySender).toHaveBeenCalledWith("simulated");
    expect(summary.sent).toBe(1);
    expect(sendMetaRecords[0]).toEqual(
      expect.objectContaining({
        simulated: true,
      })
    );
  });

  it("production selects real sender", async () => {
    const realSender: NotificationDeliverySenderPort = {
      send: jest.fn().mockResolvedValue({
        status: "queued",
        providerMessageId: "provider-msg-1",
      }),
    };

    const createDeliverySender = jest.fn((mode: "real" | "simulated") => {
      if (mode !== "real") {
        throw new Error("expected real sender mode in production");
      }
      return realSender;
    });

    const runWeeklyDigestMock = jest.fn(
      async (
        input: NotificationRunInput,
        deps: {
          deliverySender: NotificationDeliverySenderPort;
        }
      ): Promise<NotificationsEngineRunResult> => {
        const sendResult = await deps.deliverySender.send({
          run: buildRunRecord(input),
          delivery: buildDeliveryRecord(input),
          payloads: [],
        });

        return buildEngineResult(
          input,
          sendResult.status === "queued" ? "queued" : "sent"
        );
      }
    );

    const summary = await runWeeklyDigestScheduler({
      vercelEnv: "production",
      now: jest
        .fn<Date, []>()
        .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
        .mockReturnValue(new Date("2026-03-09T04:00:01.000Z")),
      captureMessage: jest.fn(),
      captureException: jest.fn(),
      logger: createSilentLogger(),
      fetchAudienceUserIds: async () => ["user-prod"],
      createDeliverySender,
      createRuntimeDeps: ({ deliverySender }) =>
        ({
          deliverySender,
        }) as never,
      runWeeklyDigestForUser: runWeeklyDigestMock,
    });

    expect(createDeliverySender).toHaveBeenCalledWith("real");
    expect(summary.sent).toBe(1);
    expect(realSender.send).toHaveBeenCalledTimes(1);
  });

  it("returns correct global batch summary fields", async () => {
    const outcomesByUser: Record<string, NotificationRuntimeOutcome> = {
      "user-sent": "sent",
      "user-queued": "queued",
      "user-skipped": "skipped",
    };

    const summary = await runWeeklyDigestScheduler({
      maxAttempts: 1,
      now: jest
        .fn<Date, []>()
        .mockReturnValueOnce(new Date("2026-03-09T04:00:00.000Z"))
        .mockReturnValue(new Date("2026-03-09T04:00:00.250Z")),
      captureMessage: jest.fn(),
      captureException: jest.fn(),
      logger: createSilentLogger(),
      fetchAudienceUserIds: async () => [
        "user-sent",
        "user-queued",
        "user-skipped",
        "user-failed",
      ],
      resolveDeliveryMode: () => "simulated",
      createDeliverySender: () =>
        ({
          send: jest.fn(),
        }) as unknown as NotificationDeliverySenderPort,
      createRuntimeDeps: () => ({}) as never,
      runWeeklyDigestForUser: async input => {
        if (input.userId === "user-failed") {
          throw new Error("terminal");
        }

        return buildEngineResult(input, outcomesByUser[input.userId]!);
      },
    });

    expect(summary).toEqual(
      expect.objectContaining({
        audienceSize: 4,
        processed: 4,
        sent: 2,
        skipped: 1,
        failed: 1,
        durationMs: 250,
      })
    );
    expect(summary.period.periodKey).toMatch(/^\d{4}-W\d{2}$/);
  });
});
