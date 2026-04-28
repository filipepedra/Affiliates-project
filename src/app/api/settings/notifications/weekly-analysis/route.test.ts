/** @jest-environment node */

import { Prisma } from "@prisma/client";
import { auth } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";
import { NotificationDeliverySendError } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { runWeeklyAnalysisManualTestForUser } from "@/lib/notifications/control-plane/weekly-analysis-manual-trigger";
import { checkMetaWebhookSubscriptionReadiness } from "@/lib/notifications/delivery/whatsapp/meta-webhook-readiness";
import { resetWeeklyAnalysisRateLimitStateForTests } from "./rate-limit-state";
import { POST } from "./route";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
    },
  },
}));

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
  captureMessage: jest.fn(),
}));

jest.mock(
  "@/lib/notifications/control-plane/weekly-analysis-manual-trigger",
  () => ({
    runWeeklyAnalysisManualTestForUser: jest.fn(),
  })
);

jest.mock(
  "@/lib/notifications/delivery/whatsapp/meta-webhook-readiness",
  () => ({
    checkMetaWebhookSubscriptionReadiness: jest.fn(),
  })
);

const mockedAuth = auth as jest.MockedFunction<typeof auth>;
const mockedRunWeeklyAnalysisManualTestForUser =
  runWeeklyAnalysisManualTestForUser as jest.MockedFunction<
    typeof runWeeklyAnalysisManualTestForUser
  >;
const mockedPrisma = prisma as unknown as {
  user: {
    findUnique: jest.Mock;
  };
};
const mockedCheckMetaWebhookSubscriptionReadiness =
  checkMetaWebhookSubscriptionReadiness as jest.MockedFunction<
    typeof checkMetaWebhookSubscriptionReadiness
  >;
const mockedCaptureException = Sentry.captureException as jest.MockedFunction<
  typeof Sentry.captureException
>;
const mockedCaptureMessage = Sentry.captureMessage as jest.MockedFunction<
  typeof Sentry.captureMessage
>;

function buildManualRuntimeFixture(
  overrides: { delivery?: unknown } = {}
): Parameters<typeof mockedRunWeeklyAnalysisManualTestForUser>[0] extends never
  ? never
  : Awaited<ReturnType<typeof mockedRunWeeklyAnalysisManualTestForUser>> {
  return {
    selection: {
      periodKey: "2026-04-13",
      hasMovement: true,
      period: {
        kind: "calendar_week",
        weekDefinition: "monday_to_sunday",
        timezone: "America/Sao_Paulo",
        weekRef: "2026-04-13",
        startAt: "2026-04-13T03:00:00.000Z",
        endAt: "2026-04-20T02:59:59.999Z",
      },
    },
    runtime: {
      notificationKind: "weekly_digest",
      outcome: "queued",
      run: {
        id: "run-1",
        userId: "user-1",
        status: "COMPLETED",
        triggerSource: "manual",
        notificationType: "weekly_digest",
        periodKey: "2026-04-13",
        dedupeKey: "notif:user-1:weekly_digest:2026-04-13",
        meta: {},
        error: null,
        startedAt: "2026-04-13T03:00:00.000Z",
        finishedAt: "2026-04-13T03:00:01.000Z",
        createdAt: "2026-04-13T03:00:00.000Z",
        updatedAt: "2026-04-13T03:00:01.000Z",
      },
      delivery: overrides.delivery !== undefined ? overrides.delivery : null,
      snapshot: null,
      candidates: [],
      selectedCandidates: [],
      payloads: [],
      skipReasonCodes: [],
    },
    runtimePeriodKey: "2026-04-13",
  } as Awaited<ReturnType<typeof mockedRunWeeklyAnalysisManualTestForUser>>;
}

function buildKnownRequestError(
  code: string,
  message = "prisma known request error"
) {
  const error = Object.create(
    Prisma.PrismaClientKnownRequestError.prototype
  ) as Prisma.PrismaClientKnownRequestError & { code: string };

  error.code = code;
  error.message = message;
  return error;
}

describe("/api/settings/notifications/weekly-analysis", () => {
  const originalVercelEnv = process.env.VERCEL_ENV;
  const originalMetaEnv = {
    WHATSAPP_META_API_BASE_URL: process.env.WHATSAPP_META_API_BASE_URL,
    WHATSAPP_META_API_VERSION: process.env.WHATSAPP_META_API_VERSION,
    WHATSAPP_META_PHONE_NUMBER_ID: process.env.WHATSAPP_META_PHONE_NUMBER_ID,
    WHATSAPP_META_WABA_ID: process.env.WHATSAPP_META_WABA_ID,
    WHATSAPP_META_ACCESS_TOKEN: process.env.WHATSAPP_META_ACCESS_TOKEN,
    WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME:
      process.env.WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME,
    WHATSAPP_META_WEBHOOK_VERIFY_TOKEN:
      process.env.WHATSAPP_META_WEBHOOK_VERIFY_TOKEN,
    WHATSAPP_META_APP_SECRET: process.env.WHATSAPP_META_APP_SECRET,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.VERCEL_ENV = "production";
    process.env.WHATSAPP_META_API_BASE_URL = "https://graph.facebook.com";
    process.env.WHATSAPP_META_API_VERSION = "v23.0";
    process.env.WHATSAPP_META_PHONE_NUMBER_ID = "123456789";
    process.env.WHATSAPP_META_WABA_ID = "987654321";
    process.env.WHATSAPP_META_ACCESS_TOKEN = "meta-token";
    process.env.WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME = "weekly_digest_v3";
    process.env.WHATSAPP_META_WEBHOOK_VERIFY_TOKEN = "verify-token-123";
    process.env.WHATSAPP_META_APP_SECRET = "app-secret-123";
    mockedCheckMetaWebhookSubscriptionReadiness.mockResolvedValue({
      ready: true,
      reasonCode: "subscription_messages_active",
      subscribedAppCount: 1,
      messagesSubscribedAppCount: 1,
      graphTraceId: null,
    });
    resetWeeklyAnalysisRateLimitStateForTests();
  });

  afterAll(() => {
    process.env.VERCEL_ENV = originalVercelEnv;
    process.env.WHATSAPP_META_API_BASE_URL =
      originalMetaEnv.WHATSAPP_META_API_BASE_URL;
    process.env.WHATSAPP_META_API_VERSION =
      originalMetaEnv.WHATSAPP_META_API_VERSION;
    process.env.WHATSAPP_META_PHONE_NUMBER_ID =
      originalMetaEnv.WHATSAPP_META_PHONE_NUMBER_ID;
    process.env.WHATSAPP_META_WABA_ID = originalMetaEnv.WHATSAPP_META_WABA_ID;
    process.env.WHATSAPP_META_ACCESS_TOKEN =
      originalMetaEnv.WHATSAPP_META_ACCESS_TOKEN;
    process.env.WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME =
      originalMetaEnv.WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME;
    process.env.WHATSAPP_META_WEBHOOK_VERIFY_TOKEN =
      originalMetaEnv.WHATSAPP_META_WEBHOOK_VERIFY_TOKEN;
    process.env.WHATSAPP_META_APP_SECRET =
      originalMetaEnv.WHATSAPP_META_APP_SECRET;
  });

  it("returns unauthorized without a Clerk session", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({ userId: null });

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.errorCode).toBe("UNAUTHORIZED");
    expect(payload.correlationId).toEqual(expect.any(String));
  });

  it("returns NOT_PRODUCTION when endpoint is called outside production", async () => {
    process.env.VERCEL_ENV = "preview";

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.errorCode).toBe("NOT_PRODUCTION");
    expect(payload.correlationId).toEqual(expect.any(String));
  });

  it("returns USER_NOT_FOUND when Clerk user is not mapped in database", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-missing",
    });
    mockedPrisma.user.findUnique.mockResolvedValue(null);

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.errorCode).toBe("USER_NOT_FOUND");
    expect(payload.correlationId).toEqual(expect.any(String));
  });

  it("returns MANUAL_TRIGGER_CONFIGURATION_MISSING when preflight fails", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    process.env.WHATSAPP_META_ACCESS_TOKEN = "";

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(503);
    expect(payload.errorCode).toBe("MANUAL_TRIGGER_CONFIGURATION_MISSING");
    expect(payload.error).toBe(
      "Configuração do WhatsApp incompleta. Revise as variáveis obrigatórias e tente novamente."
    );
    expect(payload.correlationId).toEqual(expect.any(String));
    expect(mockedRunWeeklyAnalysisManualTestForUser).not.toHaveBeenCalled();
    expect(mockedPrisma.user.findUnique).not.toHaveBeenCalled();
    expect(mockedCaptureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          stage: "config_preflight",
          failure_class: "config_error",
        }),
      })
    );
  });

  it("returns MANUAL_TRIGGER_CONFIGURATION_MISSING when preflight fails on invalidKeys only", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    process.env.WHATSAPP_META_API_VERSION = "bad-version";

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(503);
    expect(payload.errorCode).toBe("MANUAL_TRIGGER_CONFIGURATION_MISSING");
    expect(payload.correlationId).toEqual(expect.any(String));
    expect(mockedRunWeeklyAnalysisManualTestForUser).not.toHaveBeenCalled();
    expect(mockedPrisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("returns MANUAL_TRIGGER_CONFIGURATION_MISSING when production webhook secrets are missing", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    process.env.WHATSAPP_META_WEBHOOK_VERIFY_TOKEN = "";

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(503);
    expect(payload.errorCode).toBe("MANUAL_TRIGGER_CONFIGURATION_MISSING");
    expect(payload.correlationId).toEqual(expect.any(String));
    expect(mockedRunWeeklyAnalysisManualTestForUser).not.toHaveBeenCalled();
    expect(mockedPrisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("returns MANUAL_TRIGGER_WEBHOOK_NOT_READY when webhook subscription readiness fails", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
    });
    mockedCheckMetaWebhookSubscriptionReadiness.mockResolvedValue({
      ready: false,
      reasonCode: "messages_field_missing",
      subscribedAppCount: 1,
      messagesSubscribedAppCount: 0,
      graphTraceId: "trace-789",
    });

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(503);
    expect(payload.errorCode).toBe("MANUAL_TRIGGER_WEBHOOK_NOT_READY");
    expect(payload.error).toContain("Ref:");
    expect(payload.correlationId).toEqual(expect.any(String));
    expect(mockedRunWeeklyAnalysisManualTestForUser).not.toHaveBeenCalled();
    expect(mockedPrisma.user.findUnique).toHaveBeenCalledTimes(1);
    expect(mockedCaptureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          stage: "webhook_readiness_preflight",
          failure_class: "webhook_not_ready",
        }),
      })
    );
  });

  it("proceeds and emits Sentry warning when graph_api_error is 403 (token lacks management permission)", async () => {
    const warnSpy = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    mockedPrisma.user.findUnique.mockResolvedValue({ id: "user-1" });
    mockedCheckMetaWebhookSubscriptionReadiness.mockResolvedValue({
      ready: false,
      reasonCode: "graph_api_error",
      httpStatus: 403,
      graphTraceId: "trace-permission-denied",
    });
    mockedRunWeeklyAnalysisManualTestForUser.mockResolvedValue(
      buildManualRuntimeFixture()
    );

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(mockedRunWeeklyAnalysisManualTestForUser).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      "weekly_analysis_webhook_readiness_unverifiable",
      expect.objectContaining({
        webhookReadinessReason: "graph_api_error",
        webhookHttpStatus: 403,
        webhookGraphTraceId: "trace-permission-denied",
      })
    );
    expect(mockedCaptureMessage).toHaveBeenCalledWith(
      expect.stringContaining("readiness unverifiable"),
      expect.objectContaining({ level: "warning" })
    );
    warnSpy.mockRestore();
  });

  it("blocks when graph_api_error is 401 (revoked or invalid token, not a scope issue)", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    mockedPrisma.user.findUnique.mockResolvedValue({ id: "user-1" });
    mockedCheckMetaWebhookSubscriptionReadiness.mockResolvedValue({
      ready: false,
      reasonCode: "graph_api_error",
      httpStatus: 401,
      graphTraceId: null,
    });

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(503);
    expect(payload.errorCode).toBe("MANUAL_TRIGGER_WEBHOOK_NOT_READY");
    expect(mockedRunWeeklyAnalysisManualTestForUser).not.toHaveBeenCalled();
  });

  it("blocks when graph_api_error is 500 (transient Meta failure, not a scope issue)", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    mockedPrisma.user.findUnique.mockResolvedValue({ id: "user-1" });
    mockedCheckMetaWebhookSubscriptionReadiness.mockResolvedValue({
      ready: false,
      reasonCode: "graph_api_error",
      httpStatus: 500,
      graphTraceId: null,
    });

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(503);
    expect(payload.errorCode).toBe("MANUAL_TRIGGER_WEBHOOK_NOT_READY");
    expect(mockedRunWeeklyAnalysisManualTestForUser).not.toHaveBeenCalled();
  });

  it("blocks when webhook subscription is missing", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    mockedPrisma.user.findUnique.mockResolvedValue({ id: "user-1" });
    mockedCheckMetaWebhookSubscriptionReadiness.mockResolvedValue({
      ready: false,
      reasonCode: "subscription_missing",
      subscribedAppCount: 0,
      messagesSubscribedAppCount: 0,
      graphTraceId: null,
    });

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(503);
    expect(payload.errorCode).toBe("MANUAL_TRIGGER_WEBHOOK_NOT_READY");
    expect(mockedRunWeeklyAnalysisManualTestForUser).not.toHaveBeenCalled();
  });

  it("proceeds when WHATSAPP_META_WABA_ID is absent — readiness unverifiable but sending not blocked", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    mockedPrisma.user.findUnique.mockResolvedValue({ id: "user-1" });
    delete process.env.WHATSAPP_META_WABA_ID;
    mockedCheckMetaWebhookSubscriptionReadiness.mockResolvedValue({
      ready: false,
      reasonCode: "configuration_missing",
    });
    mockedRunWeeklyAnalysisManualTestForUser.mockResolvedValue(
      buildManualRuntimeFixture()
    );

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(mockedRunWeeklyAnalysisManualTestForUser).toHaveBeenCalledTimes(1);
  });

  it("proceeds when WHATSAPP_META_WABA_ID is non-numeric — same unverifiable bypass as absent", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    mockedPrisma.user.findUnique.mockResolvedValue({ id: "user-1" });
    process.env.WHATSAPP_META_WABA_ID = "not-a-number";
    mockedCheckMetaWebhookSubscriptionReadiness.mockResolvedValue({
      ready: false,
      reasonCode: "configuration_missing",
    });
    mockedRunWeeklyAnalysisManualTestForUser.mockResolvedValue(
      buildManualRuntimeFixture()
    );

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(mockedRunWeeklyAnalysisManualTestForUser).toHaveBeenCalledTimes(1);
  });

  it("dispatches the manual test for the authenticated user", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
    });
    mockedRunWeeklyAnalysisManualTestForUser.mockResolvedValue({
      selection: {
        periodKey: "2026-04-13",
        hasMovement: true,
        period: {
          kind: "calendar_week",
          weekDefinition: "monday_to_sunday",
          timezone: "America/Sao_Paulo",
          weekRef: "2026-04-13",
          startAt: "2026-04-13T03:00:00.000Z",
          endAt: "2026-04-20T02:59:59.999Z",
        },
      },
      runtime: {
        notificationKind: "weekly_digest",
        outcome: "queued",
        run: {
          id: "run-1",
          userId: "user-1",
          status: "COMPLETED",
          triggerSource: "manual",
          notificationType: "weekly_digest",
          periodKey: "2026-04-13",
          dedupeKey: "notif:user-1:weekly_digest:2026-04-13",
          meta: {},
          error: null,
          startedAt: "2026-04-13T03:00:00.000Z",
          finishedAt: "2026-04-13T03:00:01.000Z",
          createdAt: "2026-04-13T03:00:00.000Z",
          updatedAt: "2026-04-13T03:00:01.000Z",
        },
        delivery: {
          id: "delivery-1",
          notificationRunId: "run-1",
          userId: "user-1",
          channel: "WHATSAPP",
          status: "QUEUED",
          dedupeKey: "weekly_digest:whatsapp:user-1:2026-04-13",
          periodKey: "2026-04-13",
          destination: "+5511999999999",
          attemptCount: 1,
          providerMessageId: "wamid.123",
          error: null,
          meta: {},
          queuedAt: "2026-04-13T03:00:01.000Z",
          sentAt: null,
          failedAt: null,
          createdAt: "2026-04-13T03:00:00.000Z",
          updatedAt: "2026-04-13T03:00:01.000Z",
        },
        snapshot: null,
        candidates: [],
        selectedCandidates: [],
        payloads: [],
        skipReasonCodes: [],
      },
      runtimePeriodKey: "2026-04-13:manualretry:run-1",
    });

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(mockedRunWeeklyAnalysisManualTestForUser).toHaveBeenCalledWith({
      userId: "user-1",
    });
    expect(payload.data.trigger.request.canonicalPeriodKey).toBe("2026-04-13");
    expect(payload.data.trigger.request.runtimePeriodKey).toMatch(
      /^2026-04-13:manualretry:/
    );
    expect(payload.data.trigger.request.runtimePeriodKey).not.toBe(
      "2026-04-13"
    );
    expect(payload.data.selection).toEqual({
      periodKey: "2026-04-13",
      hasMovement: true,
      startAt: "2026-04-13T03:00:00.000Z",
      endAt: "2026-04-20T02:59:59.999Z",
    });
    expect(payload.data.trigger.runtimeOutcome).toBe("queued");
    expect(payload.correlationId).toEqual(expect.any(String));
  });

  it("creates a new runtimePeriodKey on each valid click attempt", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
    });
    let runtimeAttempt = 0;
    mockedRunWeeklyAnalysisManualTestForUser.mockImplementation(async () => {
      runtimeAttempt += 1;
      return {
        selection: {
          periodKey: "2026-04-13",
          hasMovement: true,
          period: {
            kind: "calendar_week",
            weekDefinition: "monday_to_sunday",
            timezone: "America/Sao_Paulo",
            weekRef: "2026-04-13",
            startAt: "2026-04-13T03:00:00.000Z",
            endAt: "2026-04-20T02:59:59.999Z",
          },
        },
        runtime: {
          notificationKind: "weekly_digest",
          outcome: "queued",
          run: {
            id: "run-1",
            userId: "user-1",
            status: "COMPLETED",
            triggerSource: "manual",
            notificationType: "weekly_digest",
            periodKey: "2026-04-13",
            dedupeKey: "notif:user-1:weekly_digest:2026-04-13",
            meta: {},
            error: null,
            startedAt: "2026-04-13T03:00:00.000Z",
            finishedAt: "2026-04-13T03:00:01.000Z",
            createdAt: "2026-04-13T03:00:00.000Z",
            updatedAt: "2026-04-13T03:00:01.000Z",
          },
          delivery: null,
          snapshot: null,
          candidates: [],
          selectedCandidates: [],
          payloads: [],
          skipReasonCodes: [],
        },
        runtimePeriodKey: `2026-04-13:manualretry:run-${runtimeAttempt}`,
      };
    });

    const firstResponse = await POST();
    const firstPayload = await firstResponse.json();
    resetWeeklyAnalysisRateLimitStateForTests();
    const secondResponse = await POST();
    const secondPayload = await secondResponse.json();

    expect(firstResponse.status).toBe(200);
    expect(secondResponse.status).toBe(200);
    expect(firstPayload.data.trigger.request.runtimePeriodKey).toMatch(
      /^2026-04-13:manualretry:/
    );
    expect(secondPayload.data.trigger.request.runtimePeriodKey).toMatch(
      /^2026-04-13:manualretry:/
    );
    expect(firstPayload.data.trigger.request.runtimePeriodKey).not.toBe(
      secondPayload.data.trigger.request.runtimePeriodKey
    );
  });

  it("returns MANUAL_TRIGGER_TEMPLATE_REJECTED with correlationId on provider template rejection", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
    });
    mockedRunWeeklyAnalysisManualTestForUser.mockRejectedValue(
      new NotificationDeliverySendError({
        message: "template rejected",
        normalizedError: {
          provider: "meta_cloud_api",
          failureClass: "terminal",
          reasonCode: "template_request_rejected",
          httpStatus: 400,
          providerCode: "132018",
          providerTraceId: "trace-123",
        },
      })
    );

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(502);
    expect(payload.errorCode).toBe("MANUAL_TRIGGER_TEMPLATE_REJECTED");
    expect(payload.error).toContain("132018");
    expect(payload.correlationId).toEqual(expect.any(String));
  });

  it("returns MANUAL_TRIGGER_PROVIDER_ERROR for other provider send failures", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
    });
    mockedRunWeeklyAnalysisManualTestForUser.mockRejectedValue(
      new NotificationDeliverySendError({
        message: "provider unavailable",
        normalizedError: {
          provider: "meta_cloud_api",
          failureClass: "retryable",
          reasonCode: "provider_unavailable",
          httpStatus: 503,
          providerTraceId: "trace-456",
        },
      })
    );

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(502);
    expect(payload.errorCode).toBe("MANUAL_TRIGGER_PROVIDER_ERROR");
    expect(payload.error).toBe(
      "Falha do provedor ao enviar a analise semanal."
    );
    expect(payload.correlationId).toEqual(expect.any(String));
  });

  it("maps provider configuration_missing failures to MANUAL_TRIGGER_CONFIGURATION_MISSING", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
    });
    mockedRunWeeklyAnalysisManualTestForUser.mockRejectedValue(
      new NotificationDeliverySendError({
        message: "configuration missing",
        normalizedError: {
          provider: "meta_cloud_api",
          failureClass: "terminal",
          reasonCode: "configuration_missing",
        },
      })
    );

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(503);
    expect(payload.errorCode).toBe("MANUAL_TRIGGER_CONFIGURATION_MISSING");
    expect(payload.error).toBe(
      "Configuração do WhatsApp incompleta. Revise as variáveis obrigatórias e tente novamente."
    );
    expect(payload.correlationId).toEqual(expect.any(String));
  });

  it("returns MANUAL_TRIGGER_CONFLICT on idempotency unique conflict", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
    });
    mockedRunWeeklyAnalysisManualTestForUser.mockRejectedValue(
      buildKnownRequestError("P2002")
    );

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(409);
    expect(payload.errorCode).toBe("MANUAL_TRIGGER_CONFLICT");
    expect(payload.correlationId).toEqual(expect.any(String));
  });

  it("returns correlationId and stable errorCode on runtime failure", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
    });
    mockedRunWeeklyAnalysisManualTestForUser.mockRejectedValue(
      new Error("forced failure")
    );

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload).toMatchObject({
      success: false,
      errorCode: "MANUAL_TRIGGER_FAILED",
      error: "Falha ao disparar a analise semanal.",
    });
    expect(payload.correlationId).toEqual(expect.any(String));
    expect(mockedCaptureException).toHaveBeenCalledTimes(1);
  });

  it("returns RATE_LIMITED on repeated trigger within cooldown window", async () => {
    (mockedAuth as unknown as jest.Mock).mockResolvedValue({
      userId: "clerk-user-1",
    });
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
    });
    mockedRunWeeklyAnalysisManualTestForUser.mockResolvedValue({
      selection: {
        periodKey: "2026-04-13",
        hasMovement: true,
        period: {
          kind: "calendar_week",
          weekDefinition: "monday_to_sunday",
          timezone: "America/Sao_Paulo",
          weekRef: "2026-04-13",
          startAt: "2026-04-13T03:00:00.000Z",
          endAt: "2026-04-20T02:59:59.999Z",
        },
      },
      runtime: {
        notificationKind: "weekly_digest",
        outcome: "queued",
        run: {
          id: "run-1",
          userId: "user-1",
          status: "COMPLETED",
          triggerSource: "manual",
          notificationType: "weekly_digest",
          periodKey: "2026-04-13",
          dedupeKey: "notif:user-1:weekly_digest:2026-04-13",
          meta: {},
          error: null,
          startedAt: "2026-04-13T03:00:00.000Z",
          finishedAt: "2026-04-13T03:00:01.000Z",
          createdAt: "2026-04-13T03:00:00.000Z",
          updatedAt: "2026-04-13T03:00:01.000Z",
        },
        delivery: {
          id: "delivery-1",
          notificationRunId: "run-1",
          userId: "user-1",
          channel: "WHATSAPP",
          status: "QUEUED",
          dedupeKey: "weekly_digest:whatsapp:user-1:2026-04-13",
          periodKey: "2026-04-13",
          destination: "+5511999999999",
          attemptCount: 1,
          providerMessageId: "wamid.123",
          error: null,
          meta: {},
          queuedAt: "2026-04-13T03:00:01.000Z",
          sentAt: null,
          failedAt: null,
          createdAt: "2026-04-13T03:00:00.000Z",
          updatedAt: "2026-04-13T03:00:01.000Z",
        },
        snapshot: null,
        candidates: [],
        selectedCandidates: [],
        payloads: [],
        skipReasonCodes: [],
      },
      runtimePeriodKey: "2026-04-13:manualretry:run-1",
    });

    const firstResponse = await POST();
    const secondResponse = await POST();
    const secondPayload = await secondResponse.json();

    expect(firstResponse.status).toBe(200);
    expect(secondResponse.status).toBe(429);
    expect(secondPayload.errorCode).toBe("RATE_LIMITED");
    expect(mockedRunWeeklyAnalysisManualTestForUser).toHaveBeenCalledTimes(1);
    expect(mockedCheckMetaWebhookSubscriptionReadiness).toHaveBeenCalledTimes(
      1
    );
  });
});
