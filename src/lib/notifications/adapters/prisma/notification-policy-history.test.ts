/** @jest-environment node */

jest.mock("@/lib/prisma", () => ({
  prisma: {
    notificationDelivery: {
      findFirst: jest.fn(),
    },
  },
}));

import { NotificationChannel, NotificationDeliveryStatus } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { createPrismaNotificationPolicyHistory } from "./notification-policy-history";

const mockFindFirst = prisma.notificationDelivery.findFirst as jest.Mock;

function createParams() {
  return {
    userId: "user-123",
    periodKey: "2026-W08",
    periodStartAt: "2026-02-15T03:00:00.000Z",
    periodEndAt: "2026-02-22T02:59:59.999Z",
  };
}

describe("notification-policy-history", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFindFirst.mockResolvedValue(null);
  });

  it("filters the exact-period lookup by user, channel, blocking statuses, kind, and periodKey", async () => {
    await createPrismaNotificationPolicyHistory().findWeeklyDigestWhatsAppHistory(
      createParams()
    );

    expect(mockFindFirst).toHaveBeenCalledTimes(2);
    expect(mockFindFirst.mock.calls[0][0]).toEqual({
      where: {
        userId: "user-123",
        channel: NotificationChannel.WHATSAPP,
        status: {
          in: [
            NotificationDeliveryStatus.QUEUED,
            NotificationDeliveryStatus.SENT,
          ],
        },
        notificationRun: {
          is: {
            notificationType: "weekly_digest",
          },
        },
        periodKey: "2026-W08",
      },
      select: {
        id: true,
        notificationRunId: true,
      },
    });
  });

  it("filters the equivalent-window lookup by the same semantic tuple and the active time window", async () => {
    await createPrismaNotificationPolicyHistory().findWeeklyDigestWhatsAppHistory(
      createParams()
    );

    expect(mockFindFirst.mock.calls[1][0]).toEqual({
      where: {
        userId: "user-123",
        channel: NotificationChannel.WHATSAPP,
        status: {
          in: [
            NotificationDeliveryStatus.QUEUED,
            NotificationDeliveryStatus.SENT,
          ],
        },
        notificationRun: {
          is: {
            notificationType: "weekly_digest",
          },
        },
        periodKey: {
          not: "2026-W08",
        },
        OR: [
          {
            sentAt: {
              gte: new Date("2026-02-15T03:00:00.000Z"),
              lte: new Date("2026-02-22T02:59:59.999Z"),
            },
          },
          {
            queuedAt: {
              gte: new Date("2026-02-15T03:00:00.000Z"),
              lte: new Date("2026-02-22T02:59:59.999Z"),
            },
          },
          {
            createdAt: {
              gte: new Date("2026-02-15T03:00:00.000Z"),
              lte: new Date("2026-02-22T02:59:59.999Z"),
            },
          },
        ],
      },
      select: {
        id: true,
        notificationRunId: true,
      },
    });
  });

  it("maps returned rows into the compact policy history summary", async () => {
    mockFindFirst
      .mockResolvedValueOnce({
        id: "delivery-exact",
        notificationRunId: "run-exact",
      })
      .mockResolvedValueOnce({
        id: "delivery-window",
        notificationRunId: "run-window",
      });

    const result =
      await createPrismaNotificationPolicyHistory().findWeeklyDigestWhatsAppHistory(
        createParams()
      );

    expect(result).toEqual({
      exactPeriodDeliveryExists: true,
      exactPeriodDeliveryId: "delivery-exact",
      exactPeriodRunId: "run-exact",
      recentEquivalentDeliveryExists: true,
      recentEquivalentDeliveryId: "delivery-window",
    });
  });

  it("treats only QUEUED and SENT as blocking statuses", async () => {
    await createPrismaNotificationPolicyHistory().findWeeklyDigestWhatsAppHistory(
      createParams()
    );

    expect(mockFindFirst.mock.calls[0][0].where.status.in).toEqual([
      NotificationDeliveryStatus.QUEUED,
      NotificationDeliveryStatus.SENT,
    ]);
    expect(mockFindFirst.mock.calls[1][0].where.status.in).toEqual([
      NotificationDeliveryStatus.QUEUED,
      NotificationDeliveryStatus.SENT,
    ]);
    expect(mockFindFirst.mock.calls[0][0].where.status.in).not.toContain(
      NotificationDeliveryStatus.FAILED
    );
    expect(mockFindFirst.mock.calls[0][0].where.status.in).not.toContain(
      NotificationDeliveryStatus.SKIPPED
    );
  });
});
