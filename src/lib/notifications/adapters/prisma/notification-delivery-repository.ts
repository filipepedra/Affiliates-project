import {
  NotificationRunStatus,
  NotificationDeliveryStatus,
  type Prisma,
  type NotificationDelivery,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import type {
  NotificationDeliveryRepositoryPort,
  PersistedNotificationDelivery,
} from "../../ports";
import {
  mergeMeta,
  toDate,
  toInputMeta,
  toMetaRecord,
} from "./prisma-notification-utils";

type NotificationDeliveryRepositoryPrismaClient = Pick<
  typeof prisma,
  "notificationDelivery"
>;

export type WeeklyDigestMonitoringOutcome =
  | "blocked_or_skipped"
  | "queued"
  | "sent"
  | "failed";

function buildFailedOutcomeWhere(): Prisma.NotificationRunWhereInput {
  return {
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
  };
}

function buildNoFailedOutcomeWhere(): Prisma.NotificationRunWhereInput {
  return {
    AND: [
      {
        status: {
          not: NotificationRunStatus.FAILED,
        },
      },
      {
        notificationDeliveries: {
          none: {
            status: NotificationDeliveryStatus.FAILED,
          },
        },
      },
    ],
  };
}

function buildMonitoringOutcomeWhere(
  outcome: WeeklyDigestMonitoringOutcome
): Prisma.NotificationRunWhereInput {
  switch (outcome) {
    case "failed":
      return buildFailedOutcomeWhere();
    case "sent":
      return {
        AND: [
          buildNoFailedOutcomeWhere(),
          {
            notificationDeliveries: {
              some: {
                status: NotificationDeliveryStatus.SENT,
              },
            },
          },
        ],
      };
    case "queued":
      return {
        AND: [
          buildNoFailedOutcomeWhere(),
          {
            notificationDeliveries: {
              none: {
                status: NotificationDeliveryStatus.SENT,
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
      };
    case "blocked_or_skipped":
      return {
        AND: [
          buildNoFailedOutcomeWhere(),
          {
            notificationDeliveries: {
              none: {
                status: NotificationDeliveryStatus.SENT,
              },
            },
          },
          {
            notificationDeliveries: {
              none: {
                status: NotificationDeliveryStatus.QUEUED,
              },
            },
          },
        ],
      };
  }
}

export function buildWeeklyDigestMonitoringRunDeliveryWhere(params: {
  deliveryStatuses?: NotificationDeliveryStatus[];
  outcomes?: WeeklyDigestMonitoringOutcome[];
}): Prisma.NotificationRunWhereInput {
  const conditions: Prisma.NotificationRunWhereInput[] = [];

  if (params.deliveryStatuses && params.deliveryStatuses.length > 0) {
    conditions.push({
      notificationDeliveries: {
        some: {
          status: {
            in: params.deliveryStatuses,
          },
        },
      },
    });
  }

  if (params.outcomes && params.outcomes.length > 0) {
    conditions.push({
      OR: params.outcomes.map(outcome => buildMonitoringOutcomeWhere(outcome)),
    });
  }

  if (conditions.length === 0) {
    return {};
  }

  return {
    AND: conditions,
  };
}

export function serializeNotificationDelivery(
  record: NotificationDelivery
): PersistedNotificationDelivery {
  return {
    id: record.id,
    notificationRunId: record.notificationRunId,
    userId: record.userId,
    channel: record.channel,
    status: record.status,
    dedupeKey: record.dedupeKey,
    periodKey: record.periodKey,
    destination: record.destination ?? null,
    attemptCount: record.attemptCount,
    providerMessageId: record.providerMessageId ?? null,
    error: record.error ?? null,
    meta: toMetaRecord(record.meta),
    queuedAt: record.queuedAt?.toISOString() ?? null,
    sentAt: record.sentAt?.toISOString() ?? null,
    failedAt: record.failedAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function createPrismaNotificationDeliveryRepository(
  prismaClient: NotificationDeliveryRepositoryPrismaClient = prisma
): NotificationDeliveryRepositoryPort {
  return {
    async createPendingDelivery(params) {
      const createdDelivery = await prismaClient.notificationDelivery.create({
        data: {
          notificationRunId: params.notificationRunId,
          userId: params.userId,
          channel: params.channel,
          status: NotificationDeliveryStatus.PENDING,
          dedupeKey: params.dedupeKey,
          periodKey: params.periodKey,
          destination: params.destination,
          meta: toInputMeta(params.meta),
        },
      });

      return serializeNotificationDelivery(createdDelivery);
    },

    async markQueued(params) {
      const existingDelivery =
        await prismaClient.notificationDelivery.findUniqueOrThrow({
          where: {
            id: params.id,
          },
          select: {
            attemptCount: true,
            meta: true,
          },
        });
      const updatedDelivery = await prismaClient.notificationDelivery.update({
        where: {
          id: params.id,
        },
        data: {
          status: NotificationDeliveryStatus.QUEUED,
          queuedAt: toDate(params.queuedAt) ?? new Date(),
          attemptCount: existingDelivery.attemptCount + 1,
          providerMessageId: params.providerMessageId ?? null,
          meta: mergeMeta(existingDelivery.meta, params.meta),
          error: null,
        },
      });

      return serializeNotificationDelivery(updatedDelivery);
    },

    async markSent(params) {
      const existingDelivery =
        await prismaClient.notificationDelivery.findUniqueOrThrow({
          where: {
            id: params.id,
          },
          select: {
            attemptCount: true,
            meta: true,
          },
        });
      const updatedDelivery = await prismaClient.notificationDelivery.update({
        where: {
          id: params.id,
        },
        data: {
          status: NotificationDeliveryStatus.SENT,
          sentAt: toDate(params.sentAt) ?? new Date(),
          attemptCount: existingDelivery.attemptCount + 1,
          providerMessageId: params.providerMessageId ?? null,
          meta: mergeMeta(existingDelivery.meta, params.meta),
          error: null,
        },
      });

      return serializeNotificationDelivery(updatedDelivery);
    },

    async markSkipped(params) {
      const existingDelivery =
        await prismaClient.notificationDelivery.findUniqueOrThrow({
          where: {
            id: params.id,
          },
          select: {
            meta: true,
          },
        });
      const updatedDelivery = await prismaClient.notificationDelivery.update({
        where: {
          id: params.id,
        },
        data: {
          status: NotificationDeliveryStatus.SKIPPED,
          meta: {
            ...mergeMeta(existingDelivery.meta, params.meta),
            skipReasonCodes: params.skipReasonCodes,
          },
          error: null,
        },
      });

      return serializeNotificationDelivery(updatedDelivery);
    },

    async markFailed(params) {
      const existingDelivery =
        await prismaClient.notificationDelivery.findUniqueOrThrow({
          where: {
            id: params.id,
          },
          select: {
            attemptCount: true,
            meta: true,
          },
        });
      const updatedDelivery = await prismaClient.notificationDelivery.update({
        where: {
          id: params.id,
        },
        data: {
          status: NotificationDeliveryStatus.FAILED,
          failedAt: toDate(params.failedAt) ?? new Date(),
          attemptCount:
            existingDelivery.attemptCount +
            (params.incrementAttemptCount ? 1 : 0),
          meta: mergeMeta(existingDelivery.meta, params.meta),
          error: params.error,
        },
      });

      return serializeNotificationDelivery(updatedDelivery);
    },
  };
}

export const prismaNotificationDeliveryRepository =
  createPrismaNotificationDeliveryRepository();
