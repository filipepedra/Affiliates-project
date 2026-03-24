import {
  NotificationDeliveryStatus,
  NotificationRunStatus,
  type Prisma,
} from "@prisma/client";
import type {
  PersistedNotificationDelivery,
  PersistedNotificationRun,
} from "@/lib/notifications/ports";

export const WEEKLY_DIGEST_MONITORING_OUTCOMES = [
  "blocked_or_skipped",
  "queued",
  "sent",
  "failed",
] as const;

export type WeeklyDigestMonitoringOutcome =
  (typeof WEEKLY_DIGEST_MONITORING_OUTCOMES)[number];

function buildFailedSignalWhere(): Prisma.NotificationRunWhereInput {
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

function buildSentSignalWhere(): Prisma.NotificationRunWhereInput {
  return {
    notificationDeliveries: {
      some: {
        status: NotificationDeliveryStatus.SENT,
      },
    },
  };
}

function buildQueuedSignalWhere(): Prisma.NotificationRunWhereInput {
  return {
    notificationDeliveries: {
      some: {
        status: NotificationDeliveryStatus.QUEUED,
      },
    },
  };
}

export function buildWeeklyDigestMonitoringOutcomeWhere(
  outcome: WeeklyDigestMonitoringOutcome
): Prisma.NotificationRunWhereInput {
  const failedSignalWhere = buildFailedSignalWhere();
  const sentSignalWhere = buildSentSignalWhere();
  const queuedSignalWhere = buildQueuedSignalWhere();

  switch (outcome) {
    case "failed":
      return failedSignalWhere;
    case "sent":
      return {
        AND: [{ NOT: failedSignalWhere }, sentSignalWhere],
      };
    case "queued":
      return {
        AND: [
          { NOT: failedSignalWhere },
          { NOT: sentSignalWhere },
          queuedSignalWhere,
        ],
      };
    case "blocked_or_skipped":
      return {
        AND: [
          { NOT: failedSignalWhere },
          { NOT: sentSignalWhere },
          { NOT: queuedSignalWhere },
        ],
      };
  }
}

export function deriveWeeklyDigestMonitoringOutcome(params: {
  runStatus: PersistedNotificationRun["status"];
  deliveries: PersistedNotificationDelivery[];
}): WeeklyDigestMonitoringOutcome {
  const deliveryStatuses = params.deliveries.map(delivery => delivery.status);
  const hasFailedSignal =
    params.runStatus === "FAILED" ||
    deliveryStatuses.some(status => status === "FAILED");

  if (hasFailedSignal) {
    return "failed";
  }

  if (deliveryStatuses.some(status => status === "SENT")) {
    return "sent";
  }

  if (deliveryStatuses.some(status => status === "QUEUED")) {
    return "queued";
  }

  return "blocked_or_skipped";
}
