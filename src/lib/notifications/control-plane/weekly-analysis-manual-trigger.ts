import { randomUUID } from "crypto";
import * as Sentry from "@sentry/nextjs";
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
import { hashNotificationRef } from "@/lib/notifications/observability";
import {
  buildWeeklyAnalysisFollowupText,
  buildWeeklyAnalysisPayloadsForPeriod,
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

type ManualPhoneResolutionObservation = {
  phoneResolution: ResolveUserPhoneOutput;
  shouldPersistClerkPhone: boolean;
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

  const phoneResolutionObservations: ManualPhoneResolutionObservation[] = [];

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

      const phoneResolution = await resolveUserPhone(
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
      phoneResolutionObservations.push({
        phoneResolution,
        shouldPersistClerkPhone:
          !user.phone &&
          phoneResolution.status === "resolved" &&
          phoneResolution.source === "clerk" &&
          Boolean(phoneResolution.phoneE164),
      });

      return phoneResolution;
    },
    async evaluatePolicy({ runInput, snapshot, phoneResolution }) {
      return evaluateManualWeeklyAnalysisPolicy({
        runInput,
        snapshot: snapshot as NotificationSnapshot,
        phoneResolution,
      });
    },
  });

  if (runtime.outcome === "queued" || runtime.outcome === "sent") {
    const clerkPhoneResolution = phoneResolutionObservations.find(
      observation => observation.shouldPersistClerkPhone
    );

    await persistManualTriggerClerkPhoneIfNeeded({
      userId: params.userId,
      phoneResolution: clerkPhoneResolution?.phoneResolution ?? null,
      shouldPersist: Boolean(clerkPhoneResolution),
    });

    await preGenerateManualFollowupText({
      runtime,
      runtimeInput,
      hasMovement: selection.hasMovement,
      actionKey,
      canonicalPeriodKey: selection.periodKey,
    });
  }

  return {
    runtime,
    selection,
    runtimePeriodKey,
  };
}

async function persistManualTriggerClerkPhoneIfNeeded(params: {
  userId: string;
  phoneResolution: ResolveUserPhoneOutput | null;
  shouldPersist: boolean;
}) {
  if (!params.shouldPersist || !params.phoneResolution?.phoneE164) {
    return;
  }

  const updateResult = await prisma.user.updateMany({
    where: {
      id: params.userId,
      phone: null,
    },
    data: {
      phone: params.phoneResolution.phoneE164,
      phoneSource: NotificationContactSource.CLERK,
    },
  });

  if (updateResult.count === 0) {
    return;
  }

  console.info("weekly_analysis_manual_clerk_phone_persisted", {
    feature: "notifications-weekly-digest",
    component: "control-plane",
    stage: "manual_phone_persistence",
    userRef: hashNotificationRef(params.userId),
    phoneSource: NotificationContactSource.CLERK,
  });
}

async function preGenerateManualFollowupText(params: {
  runtime: NotificationsEngineRunResult;
  runtimeInput: NotificationRunInput;
  hasMovement: boolean;
  actionKey: string;
  canonicalPeriodKey: string;
}) {
  if (!params.runtime.snapshot) {
    return;
  }

  try {
    const composition = await buildWeeklyAnalysisPayloadsForPeriod({
      input: params.runtimeInput,
      snapshot: params.runtime.snapshot,
      hasMovement: params.hasMovement,
      actionKey: params.actionKey,
    });
    const followupPayload = composition.payloads[0];
    if (!followupPayload) {
      return;
    }

    const followupText = buildWeeklyAnalysisFollowupText(followupPayload);
    const currentRun = await prisma.notificationRun.findUnique({
      where: { id: params.runtime.run.id },
      select: { meta: true },
    });
    const existingMeta =
      currentRun?.meta &&
      typeof currentRun.meta === "object" &&
      !Array.isArray(currentRun.meta)
        ? (currentRun.meta as Record<string, unknown>)
        : {};

    await prisma.notificationRun.update({
      where: { id: params.runtime.run.id },
      data: {
        meta: {
          ...existingMeta,
          preGeneratedFollowupText: followupText,
          preGeneratedFollowupGenerationMode: composition.generationMode,
          ...(composition.fallbackReason
            ? { preGeneratedFollowupFallbackReason: composition.fallbackReason }
            : {}),
          preGeneratedAt: new Date().toISOString(),
        },
      },
    });

    console.info("manual_followup_pre_generation_completed", {
      feature: "notifications-weekly-digest",
      component: "control-plane",
      stage: "manual_followup_pre_generation",
      userRef: hashNotificationRef(params.runtime.run.userId),
      notificationRunRef: hashNotificationRef(params.runtime.run.id),
      canonicalPeriodKey: params.canonicalPeriodKey,
      generationMode: composition.generationMode,
      charCount: followupText.length,
    });
  } catch (error) {
    console.error("manual_followup_pre_generation_failed", {
      feature: "notifications-weekly-digest",
      component: "control-plane",
      stage: "manual_followup_pre_generation",
      userRef: hashNotificationRef(params.runtime.run.userId),
      notificationRunRef: hashNotificationRef(params.runtime.run.id),
      canonicalPeriodKey: params.canonicalPeriodKey,
      error: error instanceof Error ? error.message : "Unknown failure",
    });

    Sentry.captureException(error, {
      tags: {
        feature: "notifications-weekly-digest",
        component: "control-plane",
        stage: "manual_followup_pre_generation",
      },
      extra: {
        userRef: hashNotificationRef(params.runtime.run.userId),
        notificationRunRef: hashNotificationRef(params.runtime.run.id),
        canonicalPeriodKey: params.canonicalPeriodKey,
      },
    });
  }
}
