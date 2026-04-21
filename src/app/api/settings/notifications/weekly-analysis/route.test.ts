/** @jest-environment node */

import { auth } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";
import { prisma } from "@/lib/prisma";
import { runWeeklyAnalysisManualTestForUser } from "@/lib/notifications/control-plane/weekly-analysis-manual-trigger";
import { __resetWeeklyAnalysisRateLimitStateForTests, POST } from "./route";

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
}));

jest.mock(
  "@/lib/notifications/control-plane/weekly-analysis-manual-trigger",
  () => ({
    runWeeklyAnalysisManualTestForUser: jest.fn(),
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
const mockedCaptureException = Sentry.captureException as jest.MockedFunction<
  typeof Sentry.captureException
>;

describe("/api/settings/notifications/weekly-analysis", () => {
  const originalVercelEnv = process.env.VERCEL_ENV;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.VERCEL_ENV = "production";
    __resetWeeklyAnalysisRateLimitStateForTests();
  });

  afterAll(() => {
    process.env.VERCEL_ENV = originalVercelEnv;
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
    });

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(mockedRunWeeklyAnalysisManualTestForUser).toHaveBeenCalledWith({
      userId: "user-1",
    });
    expect(payload.data.selection).toEqual({
      periodKey: "2026-04-13",
      hasMovement: true,
      startAt: "2026-04-13T03:00:00.000Z",
      endAt: "2026-04-20T02:59:59.999Z",
    });
    expect(payload.data.trigger.runtimeOutcome).toBe("queued");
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
    });

    const firstResponse = await POST();
    const secondResponse = await POST();
    const secondPayload = await secondResponse.json();

    expect(firstResponse.status).toBe(200);
    expect(secondResponse.status).toBe(429);
    expect(secondPayload.errorCode).toBe("RATE_LIMITED");
    expect(mockedRunWeeklyAnalysisManualTestForUser).toHaveBeenCalledTimes(1);
  });
});
