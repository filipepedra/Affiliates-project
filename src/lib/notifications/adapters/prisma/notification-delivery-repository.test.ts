/** @jest-environment node */

jest.mock("@/lib/prisma", () => ({
  prisma: {
    notificationDelivery: {
      create: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      update: jest.fn(),
    },
  },
}));

import {
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationRunStatus,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import {
  buildWeeklyDigestMonitoringRunDeliveryWhere,
  createPrismaNotificationDeliveryRepository,
} from "./notification-delivery-repository";

const mockCreate = prisma.notificationDelivery.create as jest.Mock;
const mockFindUniqueOrThrow = prisma.notificationDelivery
  .findUniqueOrThrow as jest.Mock;
const mockUpdate = prisma.notificationDelivery.update as jest.Mock;

function buildNotificationDeliveryRecord(
  overrides: Record<string, unknown> = {}
) {
  return {
    id: "delivery-1",
    notificationRunId: "run-1",
    userId: "user-1",
    channel: NotificationChannel.WHATSAPP,
    status: NotificationDeliveryStatus.PENDING,
    dedupeKey: "weekly_digest:whatsapp:user-1:2026-W09",
    periodKey: "2026-W09",
    destination: "+5511999999999",
    attemptCount: 0,
    providerMessageId: null,
    error: null,
    meta: {
      notificationKind: "weekly_digest",
    },
    queuedAt: null,
    sentAt: null,
    failedAt: null,
    createdAt: new Date("2026-03-01T12:00:00.000Z"),
    updatedAt: new Date("2026-03-01T12:05:00.000Z"),
    ...overrides,
  };
}

describe("createPrismaNotificationDeliveryRepository", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("createPendingDelivery writes PENDING and returns a serialized delivery", async () => {
    mockCreate.mockResolvedValue(buildNotificationDeliveryRecord());

    const result =
      await createPrismaNotificationDeliveryRepository().createPendingDelivery({
        notificationRunId: "run-1",
        userId: "user-1",
        channel: "WHATSAPP",
        dedupeKey: "weekly_digest:whatsapp:user-1:2026-W09",
        periodKey: "2026-W09",
        destination: "+5511999999999",
        meta: {
          notificationKind: "weekly_digest",
        },
      });

    expect(mockCreate).toHaveBeenCalledWith({
      data: {
        notificationRunId: "run-1",
        userId: "user-1",
        channel: "WHATSAPP",
        status: NotificationDeliveryStatus.PENDING,
        dedupeKey: "weekly_digest:whatsapp:user-1:2026-W09",
        periodKey: "2026-W09",
        destination: "+5511999999999",
        meta: {
          notificationKind: "weekly_digest",
        },
      },
    });
    expect(result.status).toBe("PENDING");
    expect(result.meta).toEqual({
      notificationKind: "weekly_digest",
    });
  });

  it("markQueued increments attemptCount to the first send attempt and merges metadata", async () => {
    mockFindUniqueOrThrow.mockResolvedValue({
      attemptCount: 0,
      meta: {
        existing: true,
      },
    });
    mockUpdate.mockResolvedValue(
      buildNotificationDeliveryRecord({
        status: NotificationDeliveryStatus.QUEUED,
        attemptCount: 1,
        providerMessageId: "provider-1",
        queuedAt: new Date("2026-03-01T12:06:00.000Z"),
        meta: {
          existing: true,
          provider: "twilio",
        },
      })
    );

    const result =
      await createPrismaNotificationDeliveryRepository().markQueued({
        id: "delivery-1",
        providerMessageId: "provider-1",
        meta: {
          provider: "twilio",
        },
      });

    expect(mockUpdate).toHaveBeenCalledWith({
      where: {
        id: "delivery-1",
      },
      data: {
        status: NotificationDeliveryStatus.QUEUED,
        queuedAt: expect.any(Date),
        attemptCount: 1,
        providerMessageId: "provider-1",
        meta: {
          existing: true,
          provider: "twilio",
        },
        error: null,
      },
    });
    expect(result.status).toBe("QUEUED");
    expect(result.attemptCount).toBe(1);
    expect(result.providerMessageId).toBe("provider-1");
  });

  it("markSent increments attemptCount and stores sent metadata", async () => {
    mockFindUniqueOrThrow.mockResolvedValue({
      attemptCount: 0,
      meta: {
        existing: true,
      },
    });
    mockUpdate.mockResolvedValue(
      buildNotificationDeliveryRecord({
        status: NotificationDeliveryStatus.SENT,
        attemptCount: 1,
        providerMessageId: "provider-2",
        sentAt: new Date("2026-03-01T12:07:00.000Z"),
        meta: {
          existing: true,
          provider: "meta",
        },
      })
    );

    const result = await createPrismaNotificationDeliveryRepository().markSent({
      id: "delivery-1",
      providerMessageId: "provider-2",
      meta: {
        provider: "meta",
      },
    });

    expect(mockUpdate).toHaveBeenCalledWith({
      where: {
        id: "delivery-1",
      },
      data: {
        status: NotificationDeliveryStatus.SENT,
        sentAt: expect.any(Date),
        attemptCount: 1,
        providerMessageId: "provider-2",
        meta: {
          existing: true,
          provider: "meta",
        },
        error: null,
      },
    });
    expect(result.status).toBe("SENT");
    expect(result.sentAt).toBe("2026-03-01T12:07:00.000Z");
  });

  it("markSkipped persists explicit skipReasonCodes while keeping unrelated metadata", async () => {
    mockFindUniqueOrThrow.mockResolvedValue({
      meta: {
        notificationKind: "weekly_digest",
      },
    });
    mockUpdate.mockResolvedValue(
      buildNotificationDeliveryRecord({
        status: NotificationDeliveryStatus.SKIPPED,
        meta: {
          notificationKind: "weekly_digest",
          policyAllowed: false,
          skipReasonCodes: ["WHATSAPP_OPT_IN_REQUIRED"],
        },
      })
    );

    const result =
      await createPrismaNotificationDeliveryRepository().markSkipped({
        id: "delivery-1",
        skipReasonCodes: ["WHATSAPP_OPT_IN_REQUIRED"],
        meta: {
          policyAllowed: false,
        },
      });

    expect(mockUpdate).toHaveBeenCalledWith({
      where: {
        id: "delivery-1",
      },
      data: {
        status: NotificationDeliveryStatus.SKIPPED,
        meta: {
          notificationKind: "weekly_digest",
          policyAllowed: false,
          skipReasonCodes: ["WHATSAPP_OPT_IN_REQUIRED"],
        },
        error: null,
      },
    });
    expect(result.status).toBe("SKIPPED");
    expect(result.meta).toEqual({
      notificationKind: "weekly_digest",
      policyAllowed: false,
      skipReasonCodes: ["WHATSAPP_OPT_IN_REQUIRED"],
    });
  });

  it("markFailed keeps attemptCount at zero when send was not attempted", async () => {
    mockFindUniqueOrThrow.mockResolvedValue({
      attemptCount: 0,
      meta: {
        notificationKind: "weekly_digest",
      },
    });
    mockUpdate.mockResolvedValue(
      buildNotificationDeliveryRecord({
        status: NotificationDeliveryStatus.FAILED,
        error: "render failed",
        failedAt: new Date("2026-03-01T12:08:00.000Z"),
      })
    );

    const result =
      await createPrismaNotificationDeliveryRepository().markFailed({
        id: "delivery-1",
        error: "render failed",
        meta: {
          stage: "render_payloads",
        },
      });

    expect(mockUpdate).toHaveBeenCalledWith({
      where: {
        id: "delivery-1",
      },
      data: {
        status: NotificationDeliveryStatus.FAILED,
        failedAt: expect.any(Date),
        attemptCount: 0,
        meta: {
          notificationKind: "weekly_digest",
          stage: "render_payloads",
        },
        error: "render failed",
      },
    });
    expect(result.status).toBe("FAILED");
    expect(result.attemptCount).toBe(0);
  });

  it("markFailed increments attemptCount when the send was attempted", async () => {
    mockFindUniqueOrThrow.mockResolvedValue({
      attemptCount: 0,
      meta: {
        notificationKind: "weekly_digest",
      },
    });
    mockUpdate.mockResolvedValue(
      buildNotificationDeliveryRecord({
        status: NotificationDeliveryStatus.FAILED,
        attemptCount: 1,
        error: "provider failed",
        failedAt: new Date("2026-03-01T12:09:00.000Z"),
      })
    );

    const result =
      await createPrismaNotificationDeliveryRepository().markFailed({
        id: "delivery-1",
        error: "provider failed",
        incrementAttemptCount: true,
      });

    expect(mockUpdate).toHaveBeenCalledWith({
      where: {
        id: "delivery-1",
      },
      data: {
        status: NotificationDeliveryStatus.FAILED,
        failedAt: expect.any(Date),
        attemptCount: 1,
        meta: {
          notificationKind: "weekly_digest",
        },
        error: "provider failed",
      },
    });
    expect(result.status).toBe("FAILED");
    expect(result.attemptCount).toBe(1);
  });

  it("markQueued propagates findUniqueOrThrow failures without attempting an update", async () => {
    mockFindUniqueOrThrow.mockRejectedValue(new Error("delivery not found"));

    await expect(
      createPrismaNotificationDeliveryRepository().markQueued({
        id: "delivery-404",
      })
    ).rejects.toThrow("delivery not found");

    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("buildWeeklyDigestMonitoringRunDeliveryWhere returns empty filter when no delivery filter is provided", () => {
    expect(buildWeeklyDigestMonitoringRunDeliveryWhere({})).toEqual({});
  });

  it("buildWeeklyDigestMonitoringRunDeliveryWhere builds deterministic failed outcome filter", () => {
    expect(
      buildWeeklyDigestMonitoringRunDeliveryWhere({
        outcomes: ["failed"],
      })
    ).toEqual({
      AND: [
        {
          OR: [
            {
              OR: [
                {
                  status: NotificationRunStatus.FAILED,
                },
                {
                  notificationDeliveries: {
                    some: {
                      status: NotificationDeliveryStatus.FAILED,
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    });
  });

  it("buildWeeklyDigestMonitoringRunDeliveryWhere combines deliveryStatus with queued outcome precedence", () => {
    expect(
      buildWeeklyDigestMonitoringRunDeliveryWhere({
        deliveryStatuses: [NotificationDeliveryStatus.QUEUED],
        outcomes: ["queued"],
      })
    ).toEqual({
      AND: [
        {
          notificationDeliveries: {
            some: {
              status: {
                in: [NotificationDeliveryStatus.QUEUED],
              },
            },
          },
        },
        {
          OR: [
            {
              AND: [
                {
                  NOT: {
                    OR: [
                      {
                        status: NotificationRunStatus.FAILED,
                      },
                      {
                        notificationDeliveries: {
                          some: {
                            status: NotificationDeliveryStatus.FAILED,
                          },
                        },
                      },
                    ],
                  },
                },
                {
                  NOT: {
                    notificationDeliveries: {
                      some: {
                        status: NotificationDeliveryStatus.SENT,
                      },
                    },
                  },
                },
                {
                  notificationDeliveries: {
                    some: {
                      status: NotificationDeliveryStatus.QUEUED,
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    });
  });

  it("buildWeeklyDigestMonitoringRunDeliveryWhere builds blocked_or_skipped outcome filter", () => {
    expect(
      buildWeeklyDigestMonitoringRunDeliveryWhere({
        outcomes: ["blocked_or_skipped"],
      })
    ).toEqual({
      AND: [
        {
          OR: [
            {
              AND: [
                {
                  NOT: {
                    OR: [
                      {
                        status: NotificationRunStatus.FAILED,
                      },
                      {
                        notificationDeliveries: {
                          some: {
                            status: NotificationDeliveryStatus.FAILED,
                          },
                        },
                      },
                    ],
                  },
                },
                {
                  NOT: {
                    notificationDeliveries: {
                      some: {
                        status: NotificationDeliveryStatus.SENT,
                      },
                    },
                  },
                },
                {
                  NOT: {
                    notificationDeliveries: {
                      some: {
                        status: NotificationDeliveryStatus.QUEUED,
                      },
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    });
  });

  it("buildWeeklyDigestMonitoringRunDeliveryWhere composes multiple outcomes as distinct OR branches", () => {
    const where = buildWeeklyDigestMonitoringRunDeliveryWhere({
      outcomes: ["failed", "sent"],
    });

    expect(where).toEqual({
      AND: [
        {
          OR: [
            {
              OR: [
                {
                  status: NotificationRunStatus.FAILED,
                },
                {
                  notificationDeliveries: {
                    some: {
                      status: NotificationDeliveryStatus.FAILED,
                    },
                  },
                },
              ],
            },
            {
              AND: [
                {
                  NOT: {
                    OR: [
                      {
                        status: NotificationRunStatus.FAILED,
                      },
                      {
                        notificationDeliveries: {
                          some: {
                            status: NotificationDeliveryStatus.FAILED,
                          },
                        },
                      },
                    ],
                  },
                },
                {
                  notificationDeliveries: {
                    some: {
                      status: NotificationDeliveryStatus.SENT,
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    });
  });
});
