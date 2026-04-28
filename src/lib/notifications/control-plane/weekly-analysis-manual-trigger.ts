import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import {
  createNotificationPayloadRenderer,
  runWeeklyDigestForUser,
  type NotificationRunInput,
  type NotificationsEngineRunResult,
} from "@/lib/notifications";
import { clerkPhoneSource } from "@/lib/notifications/adapters/clerk/clerk-phone-source";
import { prismaNotificationDeliveryRepository } from "@/lib/notifications/adapters/prisma/notification-delivery-repository";
import { prismaNotificationRunRepository } from "@/lib/notifications/adapters/prisma/notification-run-repository";
import { createMetaCloudDeliveryAdapter } from "@/lib/notifications/delivery/whatsapp";
import {
  buildWeeklySnapshot,
  getLastCompleteWeeklyPeriod,
  getWeeklyPeriodFromWeekRef,
  shiftWeekRef,
  type WeeklySnapshotPeriod,
} from "@/lib/notifications/weekly-snapshot";
import {
  resolveUserPhone,
  type NotificationSnapshot,
} from "@/lib/notifications";
import type {
  PolicyBlockReasonCode,
  PolicyDecision,
} from "@/lib/notifications/policies/types";
import type { ResolveUserPhoneOutput } from "@/lib/notifications/phone-resolver";
import { NotificationContactSource } from "@prisma/client";
import {
  buildManualInsightGenerator,
  buildWeeklyAnalysisQuickReplyActionKey,
  countWeeklyTransactions,
} from "./weekly-analysis-flow";

const WEEK_LOOKBACK_LIMIT = 52;

type WeeklyAnalysisSelection = {
  period: WeeklySnapshotPeriod;
  hasMovement: boolean;
  periodKey: string;
};

type WeeklyAnalysisRuntimeKeyParams = {
  canonicalPeriodKey: string;
  runId: string;
};

export function buildWeeklyAnalysisRuntimePeriodKey(
  params: WeeklyAnalysisRuntimeKeyParams
): string {
  return `${params.canonicalPeriodKey}:manualretry:${params.runId}`;
}

export async function resolveLatestWeeklyAnalysisSelection(params: {
  userId: string;
  lookbackWeeks?: number;
  now?: Date;
}): Promise<WeeklyAnalysisSelection> {
  const now = params.now ?? new Date();
  const lookbackWeeks = params.lookbackWeeks ?? WEEK_LOOKBACK_LIMIT;
  const lastCompletePeriod = getLastCompleteWeeklyPeriod(now);

  for (let offset = 0; offset <= lookbackWeeks; offset += 1) {
    const weekRef =
      offset === 0
        ? lastCompletePeriod.weekRef
        : shiftWeekRef(lastCompletePeriod.weekRef, -offset);
    const period = getWeeklyPeriodFromWeekRef(weekRef);
    const transactionCount = await countWeeklyTransactions({
      prisma,
      userId: params.userId,
      period,
    });

    if (transactionCount > 0) {
      return {
        period,
        hasMovement: true,
        periodKey: period.weekRef,
      };
    }
  }

  return {
    period: lastCompletePeriod,
    hasMovement: false,
    periodKey: lastCompletePeriod.weekRef,
  };
}

export function evaluateManualWeeklyAnalysisPolicy(params: {
  runInput: NotificationRunInput;
  snapshot: NotificationSnapshot;
  phoneResolution: ResolveUserPhoneOutput;
}): PolicyDecision {
  // For the manual test button, only block on phone/consent issues.
  // Snapshot availability and delivery dedup checks are intentionally skipped —
  // the button must work even when the cron already sent this week or Open
  // Finance data is partially synced.
  const { runInput, snapshot, phoneResolution } = params;
  const snapshotSufficient =
    snapshot.income.status === "available" &&
    snapshot.expenses.status === "available";

  const reasons: PolicyBlockReasonCode[] = [];
  if (phoneResolution.status === "unresolved") reasons.push("PHONE_UNRESOLVED");
  if (phoneResolution.status === "invalid") reasons.push("PHONE_INVALID");
  if (phoneResolution.consentState !== "opted_in")
    reasons.push("WHATSAPP_OPT_IN_REQUIRED");

  return {
    notificationKind: "weekly_digest" as const,
    channel: "WHATSAPP" as const,
    facts: {
      phoneStatus: phoneResolution.status,
      phoneSource: phoneResolution.source,
      consentState: phoneResolution.consentState,
      snapshotSufficient,
      periodKey: runInput.idempotency.periodKey,
    },
    allowed: reasons.length === 0,
    reasons,
  };
}

export async function runWeeklyAnalysisManualTestForUser(params: {
  userId: string;
  runId?: string;
}): Promise<{
  runtime: NotificationsEngineRunResult;
  selection: WeeklyAnalysisSelection;
  runtimePeriodKey: string;
}> {
  const selection = await resolveLatestWeeklyAnalysisSelection({
    userId: params.userId,
  });
  const runId = params.runId ?? randomUUID();
  const runtimePeriodKey = buildWeeklyAnalysisRuntimePeriodKey({
    canonicalPeriodKey: selection.periodKey,
    runId,
  });
  const actionKey = buildWeeklyAnalysisQuickReplyActionKey(selection.periodKey);

  const runtimeInput: NotificationRunInput = {
    userId: params.userId,
    trigger: "manual",
    dryRun: false,
    maxNotifications: 1,
    period: selection.period,
    idempotency: {
      runId,
      idempotencyKey: `notif:${params.userId}:weekly_digest:${runtimePeriodKey}`,
      periodKey: runtimePeriodKey,
    },
  };

  const runtime = await runWeeklyDigestForUser(runtimeInput, {
    snapshotBuilder: {
      async buildSnapshot(input) {
        return buildWeeklySnapshot({
          userId: input.userId,
          period: input.period as WeeklySnapshotPeriod,
        });
      },
    },
    insightGenerator: buildManualInsightGenerator({
      hasMovement: selection.hasMovement,
      actionKey,
    }),
    payloadRenderer: createNotificationPayloadRenderer(),
    runRepository: prismaNotificationRunRepository,
    deliveryRepository: prismaNotificationDeliveryRepository,
    deliverySender: createMetaCloudDeliveryAdapter(),
    async resolvePhone({ userId }) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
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
          fallbackUserPhone:
            user.phoneSource === NotificationContactSource.USER_INPUT
              ? user.phone
              : null,
          whatsappOptIn: user.whatsappOptIn,
        },
        {
          clerkPhoneSource,
        }
      );
    },
    async evaluatePolicy({ runInput, snapshot, phoneResolution }) {
      return evaluateManualWeeklyAnalysisPolicy({
        runInput,
        snapshot: snapshot as NotificationSnapshot,
        phoneResolution,
      });
    },
  });

  return {
    runtime,
    selection,
    runtimePeriodKey,
  };
}
