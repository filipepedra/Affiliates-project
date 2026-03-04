import { NotificationRunStatus, type NotificationRun } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import type {
  NotificationRunRepositoryPort,
  PersistedNotificationRun,
} from "../../ports";
import {
  mergeMeta,
  toDate,
  toInputMeta,
  toMetaRecord,
} from "./prisma-notification-utils";

type NotificationRunRepositoryPrismaClient = Pick<
  typeof prisma,
  "notificationRun"
>;

function serializeNotificationRun(
  record: NotificationRun
): PersistedNotificationRun {
  return {
    id: record.id,
    userId: record.userId,
    status: record.status,
    triggerSource: record.triggerSource,
    notificationType: record.notificationType,
    periodKey: record.periodKey,
    dedupeKey: record.dedupeKey,
    meta: toMetaRecord(record.meta),
    error: record.error ?? null,
    startedAt: record.startedAt?.toISOString() ?? null,
    finishedAt: record.finishedAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function createPrismaNotificationRunRepository(
  prismaClient: NotificationRunRepositoryPrismaClient = prisma
): NotificationRunRepositoryPort {
  return {
    async createProcessingRun(params) {
      const createdRun = await prismaClient.notificationRun.create({
        data: {
          userId: params.userId,
          status: NotificationRunStatus.PROCESSING,
          triggerSource: params.triggerSource,
          notificationType: params.notificationType,
          periodKey: params.periodKey,
          dedupeKey: params.dedupeKey,
          meta: toInputMeta(params.meta),
          error: params.error ?? null,
          startedAt: toDate(params.startedAt) ?? new Date(),
        },
      });

      return serializeNotificationRun(createdRun);
    },

    async markCompleted(params) {
      const existingRun = await prismaClient.notificationRun.findUniqueOrThrow({
        where: {
          id: params.id,
        },
        select: {
          meta: true,
        },
      });
      const updatedRun = await prismaClient.notificationRun.update({
        where: {
          id: params.id,
        },
        data: {
          status: NotificationRunStatus.COMPLETED,
          finishedAt: toDate(params.finishedAt) ?? new Date(),
          meta: mergeMeta(existingRun.meta, params.meta),
          error: params.error === undefined ? null : params.error,
        },
      });

      return serializeNotificationRun(updatedRun);
    },

    async markFailed(params) {
      const existingRun = await prismaClient.notificationRun.findUniqueOrThrow({
        where: {
          id: params.id,
        },
        select: {
          meta: true,
        },
      });
      const updatedRun = await prismaClient.notificationRun.update({
        where: {
          id: params.id,
        },
        data: {
          status: NotificationRunStatus.FAILED,
          finishedAt: toDate(params.finishedAt) ?? new Date(),
          meta: mergeMeta(existingRun.meta, params.meta),
          error: params.error,
        },
      });

      return serializeNotificationRun(updatedRun);
    },
  };
}

export const prismaNotificationRunRepository =
  createPrismaNotificationRunRepository();
