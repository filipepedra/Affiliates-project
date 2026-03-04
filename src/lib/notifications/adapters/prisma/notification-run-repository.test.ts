/** @jest-environment node */

jest.mock("@/lib/prisma", () => ({
  prisma: {
    notificationRun: {
      create: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      update: jest.fn(),
    },
  },
}));

import { NotificationRunStatus } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { createPrismaNotificationRunRepository } from "./notification-run-repository";

const mockCreate = prisma.notificationRun.create as jest.Mock;
const mockFindUniqueOrThrow = prisma.notificationRun
  .findUniqueOrThrow as jest.Mock;
const mockUpdate = prisma.notificationRun.update as jest.Mock;

function buildNotificationRunRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: "run-1",
    userId: "user-1",
    status: NotificationRunStatus.PROCESSING,
    triggerSource: "manual",
    notificationType: "weekly_digest",
    periodKey: "2026-W09",
    dedupeKey: "notif:user-1:2026-W09",
    meta: {
      existing: true,
    },
    error: null,
    startedAt: new Date("2026-03-01T12:00:00.000Z"),
    finishedAt: null,
    createdAt: new Date("2026-03-01T12:00:00.000Z"),
    updatedAt: new Date("2026-03-01T12:05:00.000Z"),
    ...overrides,
  };
}

describe("createPrismaNotificationRunRepository", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("createProcessingRun writes PROCESSING immediately and returns a serialized run", async () => {
    mockCreate.mockResolvedValue(
      buildNotificationRunRecord({
        meta: {
          dryRun: false,
          runId: "run-key",
        },
      })
    );

    const result =
      await createPrismaNotificationRunRepository().createProcessingRun({
        userId: "user-1",
        triggerSource: "manual",
        notificationType: "weekly_digest",
        periodKey: "2026-W09",
        dedupeKey: "notif:user-1:2026-W09",
        meta: {
          dryRun: false,
          runId: "run-key",
        },
      });

    expect(mockCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "user-1",
        status: NotificationRunStatus.PROCESSING,
        triggerSource: "manual",
        notificationType: "weekly_digest",
        periodKey: "2026-W09",
        dedupeKey: "notif:user-1:2026-W09",
        meta: {
          dryRun: false,
          runId: "run-key",
        },
        error: null,
        startedAt: expect.any(Date),
      }),
    });
    expect(result).toEqual({
      id: "run-1",
      userId: "user-1",
      status: "PROCESSING",
      triggerSource: "manual",
      notificationType: "weekly_digest",
      periodKey: "2026-W09",
      dedupeKey: "notif:user-1:2026-W09",
      meta: {
        dryRun: false,
        runId: "run-key",
      },
      error: null,
      startedAt: "2026-03-01T12:00:00.000Z",
      finishedAt: null,
      createdAt: "2026-03-01T12:00:00.000Z",
      updatedAt: "2026-03-01T12:05:00.000Z",
    });
  });

  it("markCompleted merges metadata, clears error by default, and writes COMPLETED", async () => {
    mockFindUniqueOrThrow.mockResolvedValue({
      meta: {
        existing: true,
      },
    });
    mockUpdate.mockResolvedValue(
      buildNotificationRunRecord({
        status: NotificationRunStatus.COMPLETED,
        meta: {
          existing: true,
          outcome: "sent",
        },
        error: null,
        finishedAt: new Date("2026-03-01T12:10:00.000Z"),
      })
    );

    const result = await createPrismaNotificationRunRepository().markCompleted({
      id: "run-1",
      meta: {
        outcome: "sent",
      },
    });

    expect(mockFindUniqueOrThrow).toHaveBeenCalledWith({
      where: {
        id: "run-1",
      },
      select: {
        meta: true,
      },
    });
    expect(mockUpdate).toHaveBeenCalledWith({
      where: {
        id: "run-1",
      },
      data: {
        status: NotificationRunStatus.COMPLETED,
        finishedAt: expect.any(Date),
        meta: {
          existing: true,
          outcome: "sent",
        },
        error: null,
      },
    });
    expect(result.status).toBe("COMPLETED");
    expect(result.meta).toEqual({
      existing: true,
      outcome: "sent",
    });
    expect(result.finishedAt).toBe("2026-03-01T12:10:00.000Z");
  });

  it("markFailed preserves prior metadata, writes FAILED, and stores the error summary", async () => {
    mockFindUniqueOrThrow.mockResolvedValue({
      meta: {
        existing: true,
      },
    });
    mockUpdate.mockResolvedValue(
      buildNotificationRunRecord({
        status: NotificationRunStatus.FAILED,
        meta: {
          existing: true,
          stage: "send_delivery",
        },
        error: "provider failed",
        finishedAt: new Date("2026-03-01T12:11:00.000Z"),
      })
    );

    const result = await createPrismaNotificationRunRepository().markFailed({
      id: "run-1",
      error: "provider failed",
      meta: {
        stage: "send_delivery",
      },
    });

    expect(mockUpdate).toHaveBeenCalledWith({
      where: {
        id: "run-1",
      },
      data: {
        status: NotificationRunStatus.FAILED,
        finishedAt: expect.any(Date),
        meta: {
          existing: true,
          stage: "send_delivery",
        },
        error: "provider failed",
      },
    });
    expect(result.status).toBe("FAILED");
    expect(result.error).toBe("provider failed");
    expect(result.meta).toEqual({
      existing: true,
      stage: "send_delivery",
    });
  });

  it("markCompleted propagates findUniqueOrThrow failures without attempting an update", async () => {
    mockFindUniqueOrThrow.mockRejectedValue(new Error("run not found"));

    await expect(
      createPrismaNotificationRunRepository().markCompleted({
        id: "run-404",
      })
    ).rejects.toThrow("run not found");

    expect(mockUpdate).not.toHaveBeenCalled();
  });
});
