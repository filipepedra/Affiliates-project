import {
  type NotificationDelivery,
  type NotificationDeliveryStatus,
  NotificationRunStatus,
  type NotificationRun,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import type { WeeklyDigestMonitoringOutcome } from "@/lib/notifications/monitoring/weekly-digest-monitoring-outcome";
import type {
  PersistedNotificationDelivery,
  NotificationRunRepositoryPort,
  PersistedNotificationRun,
} from "../../ports";
import {
  mergeMeta,
  toDate,
  toInputMeta,
  toMetaRecord,
} from "./prisma-notification-utils";
import {
  buildWeeklyDigestMonitoringRunDeliveryWhere,
  serializeNotificationDelivery,
} from "./notification-delivery-repository";

type NotificationRunRepositoryPrismaClient = Pick<
  typeof prisma,
  "notificationRun"
>;

export type NotificationRunWithDeliveriesForMonitoring = {
  run: PersistedNotificationRun;
  deliveries: PersistedNotificationDelivery[];
};

export type ListWeeklyDigestMonitoringRunsParams = {
  periodKey?: string;
  runStatuses?: NotificationRunStatus[];
  deliveryStatuses?: NotificationDeliveryStatus[];
  outcomes?: WeeklyDigestMonitoringOutcome[];
  limit: number;
  offset: number;
};

export type ListWeeklyDigestMonitoringRunsResult = {
  runs: NotificationRunWithDeliveriesForMonitoring[];
  count: number;
};

const MAX_MONITORING_DELIVERIES_PER_RUN = 10;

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

function serializeRunWithDeliveries(
  record: NotificationRun & {
    notificationDeliveries: NotificationDelivery[];
  }
): NotificationRunWithDeliveriesForMonitoring {
  return {
    run: serializeNotificationRun(record),
    deliveries: record.notificationDeliveries.map(delivery =>
      serializeNotificationDelivery(delivery)
    ),
  };
}

export async function listWeeklyDigestMonitoringRuns(
  params: ListWeeklyDigestMonitoringRunsParams,
  prismaClient: NotificationRunRepositoryPrismaClient = prisma
): Promise<ListWeeklyDigestMonitoringRunsResult> {
  const baseWhere = {
    notificationType: "weekly_digest",
    ...(params.periodKey
      ? {
          periodKey: params.periodKey,
        }
      : {}),
    ...(params.runStatuses && params.runStatuses.length > 0
      ? {
          status: {
            in: params.runStatuses,
          },
        }
      : {}),
  };

  const deliveryFilters = buildWeeklyDigestMonitoringRunDeliveryWhere({
    deliveryStatuses: params.deliveryStatuses,
    outcomes: params.outcomes,
  });

  const where = {
    ...baseWhere,
    ...deliveryFilters,
  };

  const [count, records] = await Promise.all([
    prismaClient.notificationRun.count({
      where,
    }),
    prismaClient.notificationRun.findMany({
      where,
      orderBy: {
        createdAt: "desc",
      },
      skip: params.offset,
      take: params.limit,
      include: {
        notificationDeliveries: {
          orderBy: {
            createdAt: "desc",
          },
          take: MAX_MONITORING_DELIVERIES_PER_RUN,
        },
      },
    }),
  ]);

  return {
    count,
    runs: records.map(record => serializeRunWithDeliveries(record)),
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
