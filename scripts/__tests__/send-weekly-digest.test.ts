import {
  NotificationDeliverySendError,
  type NotificationsEngineRunResult,
} from "@/lib/notifications";
import { run } from "../notifications/send-weekly-digest";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findMany: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma") as {
  prisma: {
    user: {
      findMany: jest.Mock;
    };
  };
};

jest.mock(
  "@/lib/notifications/control-plane/weekly-digest-manual-trigger",
  () => ({
    runWeeklyDigestManualTrigger: jest.fn(),
  })
);
const { runWeeklyDigestManualTrigger } = jest.requireMock(
  "@/lib/notifications/control-plane/weekly-digest-manual-trigger"
) as {
  runWeeklyDigestManualTrigger: jest.Mock;
};

jest.mock("@/lib/notifications/delivery/whatsapp", () => ({
  readMetaCloudConfig: jest.fn(),
}));
const { readMetaCloudConfig } = jest.requireMock(
  "@/lib/notifications/delivery/whatsapp"
) as {
  readMetaCloudConfig: jest.Mock;
};

jest.mock("@/lib/notifications/weekly-snapshot", () => ({
  getLastCompleteWeeklyPeriod: jest.fn(),
  getWeeklyPeriodFromWeekRef: jest.fn(),
}));
const { getLastCompleteWeeklyPeriod, getWeeklyPeriodFromWeekRef } =
  jest.requireMock("@/lib/notifications/weekly-snapshot") as {
    getLastCompleteWeeklyPeriod: jest.Mock;
    getWeeklyPeriodFromWeekRef: jest.Mock;
  };

const DEFAULT_PERIOD = {
  kind: "calendar_week",
  weekDefinition: "monday_to_sunday",
  timezone: "America/Sao_Paulo",
  weekRef: "2026-03-30",
  startAt: "2026-03-30T00:00:00.000-03:00",
  endAt: "2026-04-05T23:59:59.999-03:00",
} as const;

function buildRuntimeResult(
  overrides: Partial<NotificationsEngineRunResult> = {}
): NotificationsEngineRunResult {
  return {
    notificationKind: "weekly_digest",
    outcome: "queued",
    run: {
      id: "run-1",
      userId: "user-1",
      status: "COMPLETED",
      triggerSource: "manual",
      notificationType: "weekly_digest",
      periodKey: "2026-03-30",
      dedupeKey: "notif:user-1:weekly_digest:2026-03-30",
      meta: {},
      error: null,
      startedAt: "2026-04-06T09:00:00.000Z",
      finishedAt: "2026-04-06T09:00:01.000Z",
      createdAt: "2026-04-06T09:00:00.000Z",
      updatedAt: "2026-04-06T09:00:01.000Z",
    },
    delivery: {
      id: "delivery-1",
      notificationRunId: "run-1",
      userId: "user-1",
      channel: "WHATSAPP",
      status: "QUEUED",
      dedupeKey: "weekly_digest:whatsapp:user-1:2026-03-30",
      periodKey: "2026-03-30",
      destination: null,
      attemptCount: 1,
      providerMessageId: "wamid.1",
      error: null,
      meta: {},
      queuedAt: "2026-04-06T09:00:01.000Z",
      sentAt: null,
      failedAt: null,
      createdAt: "2026-04-06T09:00:00.000Z",
      updatedAt: "2026-04-06T09:00:01.000Z",
    },
    snapshot: null,
    candidates: [],
    selectedCandidates: [],
    payloads: [],
    skipReasonCodes: [],
    ...overrides,
  };
}

describe("scripts/notifications/send-weekly-digest", () => {
  let exitFn: jest.Mock;
  let logSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    exitFn = jest.fn();
    logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
    errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    readMetaCloudConfig.mockReturnValue({
      apiBaseUrl: "https://graph.facebook.com",
      apiVersion: "v23.0",
      phoneNumberId: "123456789",
      accessToken: "token",
      weeklyDigestTemplateName: "weekly_digest",
      requestTimeoutMs: 10000,
    });

    prisma.user.findMany.mockResolvedValue([{ id: "user-1" }]);

    getWeeklyPeriodFromWeekRef.mockReturnValue(DEFAULT_PERIOD);
    getLastCompleteWeeklyPeriod.mockReturnValue(DEFAULT_PERIOD);

    runWeeklyDigestManualTrigger.mockResolvedValue(buildRuntimeResult());
  });

  afterEach(() => {
    logSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it("fails with usage when required args are missing", async () => {
    await run([], exitFn);

    expect(exitFn).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith("Missing required argument --email.");
    expect(errorSpy).toHaveBeenCalledWith(
      "Usage: npm run notifications:send-weekly-digest -- --email <email> --mode dry_run|live [--week-ref YYYY-MM-DD]"
    );
    expect(runWeeklyDigestManualTrigger).not.toHaveBeenCalled();
  });

  it("builds runtime input with maxNotifications fixed to 1 and prints sanitized summary", async () => {
    await run(
      [
        "--email",
        "paiva240@gmail.com",
        "--mode",
        "live",
        "--week-ref",
        "2026-03-30",
      ],
      exitFn
    );

    expect(exitFn).not.toHaveBeenCalled();
    expect(readMetaCloudConfig).toHaveBeenCalledTimes(1);
    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: {
        email: {
          equals: "paiva240@gmail.com",
          mode: "insensitive",
        },
      },
      take: 2,
      select: {
        id: true,
        email: true,
      },
    });

    const runtimeCall = runWeeklyDigestManualTrigger.mock.calls[0][0];
    expect(runtimeCall.mode).toBe("live");
    expect(runtimeCall.input).toEqual(
      expect.objectContaining({
        userId: "user-1",
        trigger: "manual",
        dryRun: false,
        maxNotifications: 1,
        period: DEFAULT_PERIOD,
      })
    );
    expect(runtimeCall.input.idempotency.periodKey).toBe("2026-03-30");
    expect(runtimeCall.input.idempotency.idempotencyKey).toBe(
      "notif:user-1:weekly_digest:2026-03-30"
    );
    expect(runtimeCall.input.idempotency.runId).toEqual(expect.any(String));

    expect(logSpy).toHaveBeenCalledTimes(1);
    const summary = JSON.parse(logSpy.mock.calls[0][0] as string);
    expect(summary).toEqual({
      runtimeOutcome: "queued",
      reasonCodes: [],
      notificationRunId: "run-1",
      notificationDeliveryId: "delivery-1",
      providerMessageId: "wamid.1",
    });
  });

  it("uses last closed Sao Paulo week when --week-ref is omitted", async () => {
    runWeeklyDigestManualTrigger.mockResolvedValue(
      buildRuntimeResult({
        outcome: "skipped",
        skipReasonCodes: ["DRY_RUN"],
      })
    );

    await run(["--email", "paiva240@gmail.com", "--mode", "dry_run"], exitFn);

    expect(exitFn).not.toHaveBeenCalled();
    expect(getLastCompleteWeeklyPeriod).toHaveBeenCalledTimes(1);
    expect(getWeeklyPeriodFromWeekRef).not.toHaveBeenCalled();
    const runtimeCall = runWeeklyDigestManualTrigger.mock.calls[0][0];
    expect(runtimeCall.input.period.weekRef).toBe("2026-03-30");
    expect(runtimeCall.input.idempotency.periodKey).toMatch(
      /^2026-03-30:dryrun:/
    );
  });

  it("fails when user is not found by email", async () => {
    prisma.user.findMany.mockResolvedValue([]);

    await run(
      [
        "--email",
        "missing@example.com",
        "--mode",
        "live",
        "--week-ref",
        "2026-03-30",
      ],
      exitFn
    );

    expect(exitFn).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(
      'User not found for email "missing@example.com".'
    );
    expect(runWeeklyDigestManualTrigger).not.toHaveBeenCalled();
  });

  it("fails when runtime reports missing WhatsApp opt-in", async () => {
    prisma.user.findMany.mockResolvedValue([{ id: "user-1" }]);
    runWeeklyDigestManualTrigger.mockResolvedValue(
      buildRuntimeResult({
        outcome: "skipped",
        skipReasonCodes: ["WHATSAPP_OPT_IN_REQUIRED"],
      })
    );

    await run(
      [
        "--email",
        "paiva240@gmail.com",
        "--mode",
        "live",
        "--week-ref",
        "2026-03-30",
      ],
      exitFn
    );

    expect(exitFn).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(
      "Weekly digest blocked: user does not have WhatsApp opt-in enabled."
    );
  });

  it("fails with clear error when Meta config is missing or invalid", async () => {
    readMetaCloudConfig.mockImplementation(() => {
      throw new NotificationDeliverySendError({
        message: "WhatsApp adapter configuration is incomplete",
        normalizedError: {
          provider: "meta_cloud_api",
          failureClass: "terminal",
          reasonCode: "configuration_missing",
        },
      });
    });

    await run(
      [
        "--email",
        "paiva240@gmail.com",
        "--mode",
        "dry_run",
        "--week-ref",
        "2026-03-30",
      ],
      exitFn
    );

    expect(exitFn).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(
      "Meta Cloud WhatsApp configuration is missing or invalid. Check WHATSAPP_META_* environment variables."
    );
    expect(runWeeklyDigestManualTrigger).not.toHaveBeenCalled();
  });

  it("fails when runtime indicates unresolved phone", async () => {
    runWeeklyDigestManualTrigger.mockResolvedValue(
      buildRuntimeResult({
        outcome: "skipped",
        skipReasonCodes: ["DRY_RUN", "PHONE_UNRESOLVED"],
      })
    );

    await run(
      [
        "--email",
        "paiva240@gmail.com",
        "--mode",
        "dry_run",
        "--week-ref",
        "2026-03-30",
      ],
      exitFn
    );

    expect(exitFn).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(
      "Weekly digest blocked: user phone is not resolvable for WhatsApp delivery."
    );
  });

  it("fails when live run is dedupe blocked for the period", async () => {
    runWeeklyDigestManualTrigger.mockResolvedValue(
      buildRuntimeResult({
        outcome: "skipped",
        skipReasonCodes: ["DELIVERY_ALREADY_EXISTS_FOR_PERIOD"],
      })
    );

    await run(
      [
        "--email",
        "paiva240@gmail.com",
        "--mode",
        "live",
        "--week-ref",
        "2026-03-30",
      ],
      exitFn
    );

    expect(exitFn).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(
      "Live weekly digest send blocked by dedupe for this period."
    );
  });

  it("fails with deterministic runtime message when outcome is failed and run is missing", async () => {
    runWeeklyDigestManualTrigger.mockResolvedValue(
      buildRuntimeResult({
        outcome: "failed",
        run: undefined,
      })
    );

    await run(
      [
        "--email",
        "paiva240@gmail.com",
        "--mode",
        "live",
        "--week-ref",
        "2026-03-30",
      ],
      exitFn
    );

    expect(exitFn).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(
      "Weekly digest runtime failed: Unknown runtime failure."
    );
  });

  it("fails when email lookup is ambiguous", async () => {
    prisma.user.findMany.mockResolvedValue([
      { id: "user-1", email: "PAIVA240@gmail.com" },
      { id: "user-2", email: "paiva240@gmail.com" },
    ]);

    await run(
      [
        "--email",
        "paiva240@gmail.com",
        "--mode",
        "live",
        "--week-ref",
        "2026-03-30",
      ],
      exitFn
    );

    expect(exitFn).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(
      'Ambiguous email match for "paiva240@gmail.com". More than one user was found.'
    );
    expect(runWeeklyDigestManualTrigger).not.toHaveBeenCalled();
  });
});
