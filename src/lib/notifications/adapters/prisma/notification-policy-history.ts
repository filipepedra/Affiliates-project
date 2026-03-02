import {
  NotificationChannel,
  NotificationDeliveryStatus,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import type {
  FindWeeklyDigestWhatsAppHistoryParams,
  NotificationPolicyHistoryPort,
} from "../../ports";

const BLOCKING_STATUSES = [
  NotificationDeliveryStatus.QUEUED,
  NotificationDeliveryStatus.SENT,
] as const;

const SELECT_DELIVERY_IDS = {
  id: true,
  notificationRunId: true,
} as const;

type NotificationPolicyHistoryPrismaClient = Pick<
  typeof prisma,
  "notificationDelivery"
>;

export function createPrismaNotificationPolicyHistory(
  prismaClient: NotificationPolicyHistoryPrismaClient = prisma
): NotificationPolicyHistoryPort {
  return {
    async findWeeklyDigestWhatsAppHistory(
      params: FindWeeklyDigestWhatsAppHistoryParams
    ) {
      const periodStartAt = new Date(params.periodStartAt);
      const periodEndAt = new Date(params.periodEndAt);
      const baseWhere = {
        userId: params.userId,
        channel: NotificationChannel.WHATSAPP,
        status: {
          in: [...BLOCKING_STATUSES],
        },
        notificationRun: {
          is: {
            notificationType: "weekly_digest",
          },
        },
      };

      const [exactPeriodDelivery, recentEquivalentDelivery] = await Promise.all(
        [
          prismaClient.notificationDelivery.findFirst({
            where: {
              ...baseWhere,
              periodKey: params.periodKey,
            },
            select: SELECT_DELIVERY_IDS,
          }),
          prismaClient.notificationDelivery.findFirst({
            where: {
              ...baseWhere,
              periodKey: {
                not: params.periodKey,
              },
              OR: [
                {
                  sentAt: {
                    gte: periodStartAt,
                    lte: periodEndAt,
                  },
                },
                {
                  queuedAt: {
                    gte: periodStartAt,
                    lte: periodEndAt,
                  },
                },
                {
                  createdAt: {
                    gte: periodStartAt,
                    lte: periodEndAt,
                  },
                },
              ],
            },
            select: SELECT_DELIVERY_IDS,
          }),
        ]
      );

      return {
        exactPeriodDeliveryExists: exactPeriodDelivery !== null,
        exactPeriodDeliveryId: exactPeriodDelivery?.id ?? null,
        exactPeriodRunId: exactPeriodDelivery?.notificationRunId ?? null,
        recentEquivalentDeliveryExists: recentEquivalentDelivery !== null,
        recentEquivalentDeliveryId: recentEquivalentDelivery?.id ?? null,
      };
    },
  };
}

export const prismaNotificationPolicyHistory =
  createPrismaNotificationPolicyHistory();
