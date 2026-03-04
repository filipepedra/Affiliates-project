import {
  NotificationDeliveryStatus,
  type NotificationDelivery,
  type Prisma,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import type {
  NotificationDeliveryRepositoryPort,
  PersistedNotificationDelivery,
} from "../../ports";

type NotificationDeliveryRepositoryPrismaClient = Pick<
  typeof prisma,
  "notificationDelivery"
>;

function toDate(value?: string): Date | undefined {
  return value ? new Date(value) : undefined;
}

function toMetaRecord(
  value: Prisma.JsonValue | null | undefined
): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
}

function toInputMeta(meta?: Record<string, unknown>): Prisma.InputJsonObject {
  return (meta ?? {}) as Prisma.InputJsonObject;
}

function mergeMeta(
  currentMeta: Prisma.JsonValue | null | undefined,
  nextMeta?: Record<string, unknown>
): Prisma.InputJsonObject {
  return {
    ...toMetaRecord(currentMeta),
    ...(nextMeta ?? {}),
  } as Prisma.InputJsonObject;
}

function serializeNotificationDelivery(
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
          } as Prisma.InputJsonObject,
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
