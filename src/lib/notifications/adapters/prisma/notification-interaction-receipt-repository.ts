import type {
  NotificationInteractionReceiptStatus,
  NotificationInteractionReceipt,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  mergeMeta,
  toDate,
  toInputMeta,
  toMetaRecord,
} from "./prisma-notification-utils";

type NotificationInteractionReceiptRepositoryPrismaClient = Pick<
  typeof prisma,
  "notificationInteractionReceipt"
>;

function serializeReceipt(
  record: NotificationInteractionReceipt
): PersistedNotificationInteractionReceipt {
  return {
    id: record.id,
    userId: record.userId,
    notificationRunId: record.notificationRunId,
    notificationDeliveryId: record.notificationDeliveryId,
    sourceMessageId: record.sourceMessageId,
    replyMessageId: record.replyMessageId ?? null,
    periodKey: record.periodKey,
    actionKey: record.actionKey,
    status: record.status,
    error: record.error ?? null,
    meta: toMetaRecord(record.meta),
    receivedAt: record.receivedAt.toISOString(),
    processedAt: record.processedAt?.toISOString() ?? null,
    sentAt: record.sentAt?.toISOString() ?? null,
    failedAt: record.failedAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export type CreatePendingNotificationInteractionReceiptParams = {
  userId: string;
  notificationRunId: string;
  notificationDeliveryId: string;
  sourceMessageId: string;
  replyMessageId?: string | null;
  periodKey: string;
  actionKey: string;
  meta?: Record<string, unknown>;
  receivedAt?: string;
};

export type UpdateNotificationInteractionReceiptParams = {
  id: string;
  status: NotificationInteractionReceiptStatus;
  error?: string | null;
  meta?: Record<string, unknown>;
  processedAt?: string;
  sentAt?: string;
  failedAt?: string;
  replyMessageId?: string | null;
};

export type PersistedNotificationInteractionReceipt = {
  id: string;
  userId: string;
  notificationRunId: string;
  notificationDeliveryId: string;
  sourceMessageId: string;
  replyMessageId: string | null;
  periodKey: string;
  actionKey: string;
  status: NotificationInteractionReceiptStatus;
  error: string | null;
  meta: Record<string, unknown>;
  receivedAt: string;
  processedAt: string | null;
  sentAt: string | null;
  failedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type NotificationInteractionReceiptRepositoryPort = {
  createPendingReceipt(
    params: CreatePendingNotificationInteractionReceiptParams
  ): Promise<PersistedNotificationInteractionReceipt>;
  upsertPendingReceipt(
    params: CreatePendingNotificationInteractionReceiptParams
  ): Promise<PersistedNotificationInteractionReceipt>;
  findByUserPeriodAction(params: {
    userId: string;
    periodKey: string;
    actionKey: string;
  }): Promise<PersistedNotificationInteractionReceipt | null>;
  claimPendingReceipt(params: {
    id: string;
    meta?: Record<string, unknown>;
    processedAt?: string;
  }): Promise<PersistedNotificationInteractionReceipt | null>;
  markSent(params: {
    id: string;
    replyMessageId?: string | null;
    meta?: Record<string, unknown>;
    sentAt?: string;
  }): Promise<PersistedNotificationInteractionReceipt>;
  markFailed(
    params: UpdateNotificationInteractionReceiptParams
  ): Promise<PersistedNotificationInteractionReceipt>;
  markIgnored(
    params: UpdateNotificationInteractionReceiptParams
  ): Promise<PersistedNotificationInteractionReceipt>;
};

export function createPrismaNotificationInteractionReceiptRepository(
  prismaClient: NotificationInteractionReceiptRepositoryPrismaClient = prisma
): NotificationInteractionReceiptRepositoryPort {
  return {
    async createPendingReceipt(params) {
      const created = await prismaClient.notificationInteractionReceipt.create({
        data: {
          userId: params.userId,
          notificationRunId: params.notificationRunId,
          notificationDeliveryId: params.notificationDeliveryId,
          sourceMessageId: params.sourceMessageId,
          replyMessageId: params.replyMessageId ?? null,
          periodKey: params.periodKey,
          actionKey: params.actionKey,
          provider: "meta_cloud_api",
          status: "PENDING",
          meta: toInputMeta(params.meta),
          receivedAt: toDate(params.receivedAt) ?? new Date(),
        },
      });

      return serializeReceipt(created);
    },

    async upsertPendingReceipt(params) {
      const record = await prismaClient.notificationInteractionReceipt.upsert({
        where: {
          userId_periodKey_actionKey: {
            userId: params.userId,
            periodKey: params.periodKey,
            actionKey: params.actionKey,
          },
        },
        create: {
          userId: params.userId,
          notificationRunId: params.notificationRunId,
          notificationDeliveryId: params.notificationDeliveryId,
          sourceMessageId: params.sourceMessageId,
          replyMessageId: params.replyMessageId ?? null,
          periodKey: params.periodKey,
          actionKey: params.actionKey,
          provider: "meta_cloud_api",
          status: "PENDING",
          meta: toInputMeta(params.meta),
          receivedAt: toDate(params.receivedAt) ?? new Date(),
        },
        update: {
          notificationRunId: params.notificationRunId,
          notificationDeliveryId: params.notificationDeliveryId,
          sourceMessageId: params.sourceMessageId,
          replyMessageId: params.replyMessageId ?? null,
          status: "PENDING",
          error: null,
          meta: toInputMeta(params.meta),
          receivedAt: toDate(params.receivedAt) ?? new Date(),
          processedAt: null,
          sentAt: null,
          failedAt: null,
        },
      });

      return serializeReceipt(record);
    },

    async findByUserPeriodAction(params) {
      const record =
        await prismaClient.notificationInteractionReceipt.findUnique({
          where: {
            userId_periodKey_actionKey: {
              userId: params.userId,
              periodKey: params.periodKey,
              actionKey: params.actionKey,
            },
          },
        });

      return record ? serializeReceipt(record) : null;
    },

    async claimPendingReceipt(params) {
      const existing =
        await prismaClient.notificationInteractionReceipt.findUnique({
          where: {
            id: params.id,
          },
          select: {
            status: true,
            meta: true,
          },
        });

      if (!existing || existing.status !== "PENDING") {
        return null;
      }

      const updatedCount =
        await prismaClient.notificationInteractionReceipt.updateMany({
          where: {
            id: params.id,
            status: "PENDING",
          },
          data: {
            status: "PROCESSING",
            processedAt: toDate(params.processedAt) ?? new Date(),
            meta: mergeMeta(existing.meta, params.meta),
            error: null,
          },
        });

      if (updatedCount.count === 0) {
        return null;
      }

      const updated =
        await prismaClient.notificationInteractionReceipt.findUniqueOrThrow({
          where: {
            id: params.id,
          },
        });

      return serializeReceipt(updated);
    },

    async markSent(params) {
      const existing =
        await prismaClient.notificationInteractionReceipt.findUniqueOrThrow({
          where: {
            id: params.id,
          },
          select: {
            meta: true,
          },
        });

      const updated = await prismaClient.notificationInteractionReceipt.update({
        where: { id: params.id },
        data: {
          status: "SENT",
          sentAt: toDate(params.sentAt) ?? new Date(),
          replyMessageId: params.replyMessageId ?? null,
          meta: mergeMeta(existing.meta, params.meta),
          error: null,
        },
      });

      return serializeReceipt(updated);
    },

    async markFailed(params) {
      const existing =
        await prismaClient.notificationInteractionReceipt.findUniqueOrThrow({
          where: {
            id: params.id,
          },
          select: {
            meta: true,
          },
        });

      const updated = await prismaClient.notificationInteractionReceipt.update({
        where: { id: params.id },
        data: {
          status: "FAILED",
          failedAt: toDate(params.failedAt) ?? new Date(),
          meta: mergeMeta(existing.meta, params.meta),
          error: params.error ?? null,
        },
      });

      return serializeReceipt(updated);
    },

    async markIgnored(params) {
      const existing =
        await prismaClient.notificationInteractionReceipt.findUniqueOrThrow({
          where: {
            id: params.id,
          },
          select: {
            meta: true,
          },
        });

      const updated = await prismaClient.notificationInteractionReceipt.update({
        where: { id: params.id },
        data: {
          status: "IGNORED",
          meta: mergeMeta(existing.meta, params.meta),
          error: params.error ?? null,
        },
      });

      return serializeReceipt(updated);
    },
  };
}

export const prismaNotificationInteractionReceiptRepository =
  createPrismaNotificationInteractionReceiptRepository();
