import { NotificationContactSource } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  defaultNotificationPayloadRenderer,
  evaluateWhatsAppWeeklyDigestPolicy,
  generateInsightCandidates,
  resolveUserPhone,
  runWeeklyDigestForUser,
  type NotificationDeliverySenderPort,
  type NotificationRunInput,
  type NotificationsEngineRunResult,
} from "@/lib/notifications";
import { clerkPhoneSource } from "@/lib/notifications/adapters/clerk/clerk-phone-source";
import { prismaNotificationDeliveryRepository } from "@/lib/notifications/adapters/prisma/notification-delivery-repository";
import { prismaNotificationPolicyHistory } from "@/lib/notifications/adapters/prisma/notification-policy-history";
import { prismaNotificationRunRepository } from "@/lib/notifications/adapters/prisma/notification-run-repository";
import { createMetaCloudDeliveryAdapter } from "@/lib/notifications/delivery/whatsapp";
import {
  buildWeeklySnapshot,
  type WeeklySnapshotPeriod,
} from "@/lib/notifications/weekly-snapshot";

export type WeeklyDigestManualTriggerMode = "dry_run" | "live";

type WeeklyDigestManualTriggerParams = {
  mode: WeeklyDigestManualTriggerMode;
  input: NotificationRunInput;
  captureException?: (error: unknown, context: Record<string, unknown>) => void;
  captureAnalytics?: (
    event: string,
    properties: Record<string, unknown>
  ) => void;
  log?: (event: Record<string, unknown>) => void;
};

function createDryRunInvariantSender(): NotificationDeliverySenderPort {
  return {
    async send() {
      throw new Error(
        "Invariant violation: live delivery sender cannot be called in dry_run mode."
      );
    },
  };
}

function toWeeklySnapshotPeriod(
  period: NotificationRunInput["period"]
): WeeklySnapshotPeriod {
  const periodWithWeeklyFields = period as NotificationRunInput["period"] & {
    weekRef?: string;
    timezone?: string;
  };

  if (period.kind !== "calendar_week") {
    throw new Error(
      "Manual weekly digest trigger only supports calendar_week."
    );
  }

  if (period.weekDefinition !== "sunday_to_saturday") {
    throw new Error(
      "Manual weekly digest trigger requires sunday_to_saturday weekDefinition."
    );
  }

  if (!periodWithWeeklyFields.weekRef) {
    throw new Error("Manual weekly digest trigger requires period.weekRef.");
  }

  if (periodWithWeeklyFields.timezone !== "America/Sao_Paulo") {
    throw new Error(
      "Manual weekly digest trigger requires period.timezone=America/Sao_Paulo."
    );
  }

  return {
    kind: "calendar_week",
    weekDefinition: "sunday_to_saturday",
    timezone: "America/Sao_Paulo",
    weekRef: periodWithWeeklyFields.weekRef,
    startAt: period.startAt,
    endAt: period.endAt,
    ...(period.label ? { label: period.label } : {}),
  };
}

function resolvePersistedFallbackPhone(user: {
  phone: string | null;
  phoneSource: NotificationContactSource | null;
}): string | null {
  return user.phoneSource === NotificationContactSource.USER_INPUT
    ? user.phone
    : null;
}

export async function runWeeklyDigestManualTrigger(
  params: WeeklyDigestManualTriggerParams
): Promise<NotificationsEngineRunResult> {
  const deliverySender =
    params.mode === "live"
      ? createMetaCloudDeliveryAdapter()
      : createDryRunInvariantSender();

  return runWeeklyDigestForUser(params.input, {
    snapshotBuilder: {
      buildSnapshot(input) {
        return buildWeeklySnapshot({
          userId: input.userId,
          period: toWeeklySnapshotPeriod(input.period),
        });
      },
    },
    insightGenerator: {
      generateCandidates({ input, snapshot }) {
        return generateInsightCandidates({
          input,
          snapshot,
        });
      },
    },
    payloadRenderer: defaultNotificationPayloadRenderer,
    runRepository: prismaNotificationRunRepository,
    deliveryRepository: prismaNotificationDeliveryRepository,
    deliverySender,
    async resolvePhone({ userId }) {
      const user = await prisma.user.findUnique({
        where: {
          id: userId,
        },
        select: {
          id: true,
          clerkId: true,
          phone: true,
          phoneSource: true,
          whatsappOptIn: true,
        },
      });

      if (!user) {
        throw new Error("Target user not found while resolving phone.");
      }

      return resolveUserPhone(
        {
          userId: user.id,
          clerkUserId: user.clerkId,
          fallbackUserPhone: resolvePersistedFallbackPhone(user),
          whatsappOptIn: user.whatsappOptIn,
        },
        {
          clerkPhoneSource,
        }
      );
    },
    evaluatePolicy({ runInput, snapshot, phoneResolution }) {
      return evaluateWhatsAppWeeklyDigestPolicy(
        {
          notificationKind: "weekly_digest",
          runInput,
          snapshot,
          phoneResolution,
        },
        {
          history: prismaNotificationPolicyHistory,
        }
      );
    },
    captureException: params.captureException,
    captureAnalytics: params.captureAnalytics,
    log: params.log,
  });
}
