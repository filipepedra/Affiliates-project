import { randomUUID } from "crypto";
import * as Sentry from "@sentry/nextjs";
import { inngest } from "@/inngest/client";
import { prisma } from "@/lib/prisma";
import { normalizePhone } from "@/lib/notifications/phone-resolver";
import { parseWeeklyAnalysisQuickReplyActionKey } from "@/lib/notifications/control-plane/weekly-analysis-flow";
import { prismaNotificationInteractionReceiptRepository } from "@/lib/notifications/adapters/prisma/notification-interaction-receipt-repository";
import { hashNotificationRef } from "@/lib/notifications/observability";

export type WhatsAppMetaWebhookChangeValue = {
  messaging_product?: string;
  metadata?: {
    display_phone_number?: string;
    phone_number_id?: string;
  };
  contacts?: Array<{
    wa_id?: string;
  }>;
  messages?: Array<{
    id?: string;
    from?: string;
    timestamp?: string;
    type?: string;
    context?: {
      id?: string;
    };
    interactive?: {
      type?: string;
      button_reply?: {
        id?: string;
        title?: string;
      };
    };
    button?: {
      payload?: string;
      text?: string;
    };
  }>;
  statuses?: Array<{
    id?: string;
    status?: string;
    timestamp?: string;
    recipient_id?: string;
    errors?: Array<{
      code?: number;
      title?: string;
      message?: string;
      details?: string;
    }>;
  }>;
};

export type WhatsAppMetaWebhookPayload = {
  object?: string;
  entry?: Array<{
    id?: string;
    changes?: Array<{
      value?: WhatsAppMetaWebhookChangeValue;
    }>;
  }>;
};

type QuickReplyWebhookEvent = {
  sourceMessageId: string;
  replyMessageId: string | null;
  contextMessageId: string | null;
  phoneE164: string;
  actionKey: string;
  buttonLabel: string | null;
  canonicalPeriodKey: string;
  extractedMessageType: "interactive" | "button";
  receivedAt: string;
};

type QuickReplyIgnoreReason =
  | "already_sent_for_period"
  | "already_pending"
  | "already_processing_recent"
  | "user_not_resolved"
  | "context_not_resolved"
  | "unsupported_or_missing_quick_reply";

type DeliveryStatusWebhookEvent = {
  providerMessageId: string;
  providerStatus: "sent" | "delivered" | "read" | "failed";
  recipientId: string | null;
  receivedAt: string;
  error: string | null;
  errorCode: number | null;
  errorTitle: string | null;
};

export type WeeklyAnalysisInteractionIngestMode =
  | "webhook_meta"
  | "replay_local";

export type WeeklyAnalysisInteractionIngestResponse = {
  success: true;
  ignored?: true;
  ignoreReason?: QuickReplyIgnoreReason;
  statusesHandled: number;
  correlationId: string;
};

function normalizeIncomingPhone(raw: string | null | undefined): string | null {
  if (!raw?.trim()) {
    return null;
  }

  const candidate = raw.trim().startsWith("+") ? raw.trim() : `+${raw.trim()}`;
  const normalized = normalizePhone(candidate);
  return normalized.status === "normalized" ? normalized.phoneE164 : null;
}

function extractQuickReplyEvent(
  payload: WhatsAppMetaWebhookPayload
): QuickReplyWebhookEvent | null {
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const changeValue = change.value;
      for (const message of changeValue?.messages ?? []) {
        if (!message) {
          continue;
        }

        let extractedMessageType:
          | QuickReplyWebhookEvent["extractedMessageType"]
          | null = null;
        let actionKey: string | null = null;
        let buttonLabel: string | null = null;

        if (message.type === "interactive") {
          const buttonReply = message.interactive?.button_reply;
          if (buttonReply?.id?.trim()) {
            extractedMessageType = "interactive";
            actionKey = buttonReply.id.trim();
            buttonLabel = buttonReply.title?.trim() || null;
          }
        } else if (message.type === "button") {
          const payloadActionKey = message.button?.payload?.trim();
          if (payloadActionKey) {
            extractedMessageType = "button";
            actionKey = payloadActionKey;
            buttonLabel = message.button?.text?.trim() || null;
          }
        }

        if (!extractedMessageType || !actionKey) {
          continue;
        }

        const parsedAction = parseWeeklyAnalysisQuickReplyActionKey(actionKey);
        if (!parsedAction) {
          continue;
        }

        const phoneE164 = normalizeIncomingPhone(
          message.from ?? changeValue?.contacts?.[0]?.wa_id
        );
        if (!phoneE164 || !message.id?.trim()) {
          continue;
        }

        return {
          sourceMessageId: message.id.trim(),
          replyMessageId: message.id.trim(),
          contextMessageId: message.context?.id?.trim() || null,
          phoneE164,
          actionKey,
          buttonLabel,
          canonicalPeriodKey: parsedAction.periodKey,
          extractedMessageType,
          receivedAt: toISOStringFromUnixTimestamp(message.timestamp),
        };
      }
    }
  }

  return null;
}

export class WebhookSignatureFailureError extends Error {
  readonly kind = "signature_failure" as const;
  readonly failureClass: string;

  constructor(message: string, failureClass = "signature_verification_failed") {
    super(message);
    this.name = "WebhookSignatureFailureError";
    this.failureClass = failureClass;
  }
}

export function classifyWebhookFailureClass(error: unknown): string {
  const message =
    error instanceof Error ? error.message.toLowerCase() : String(error);

  if (error instanceof WebhookSignatureFailureError) {
    return error.failureClass;
  }
  if (isWebhookSignatureFailure(error)) {
    return "signature_verification_failed";
  }
  if (message.includes("could not be resolved to a user")) {
    return "user_resolution_failed";
  }
  if (message.includes("could not find the weekly analysis context")) {
    return "context_resolution_failed";
  }
  if (/enqueue|inngest/.test(message)) {
    return "event_enqueue_failed";
  }
  return "webhook_processing_failed";
}

export function isWebhookSignatureFailure(error: unknown): boolean {
  if (error instanceof WebhookSignatureFailureError) return true;
  const message =
    error instanceof Error ? error.message.toLowerCase() : String(error);
  return /signature|verify/.test(message);
}

function getProcessingStaleThresholdSec(): number {
  const value = Number(process.env.PROCESSING_STALE_THRESHOLD_SEC);
  if (Number.isFinite(value) && value > 0) {
    return value;
  }

  return 300;
}

function getPendingStaleThresholdSec(): number {
  const value = Number(process.env.PENDING_STALE_THRESHOLD_SEC);
  if (Number.isFinite(value) && value > 0) {
    return value;
  }

  return 120;
}

function toEpochMilliseconds(
  value: string | Date | null | undefined
): number | null {
  if (!value) {
    return null;
  }

  if (value instanceof Date) {
    const timestamp = value.getTime();
    return Number.isFinite(timestamp) ? timestamp : null;
  }

  const trimmedValue = value.trim();
  if (!trimmedValue) {
    return null;
  }

  const parsed = Date.parse(trimmedValue);
  return Number.isFinite(parsed) ? parsed : null;
}

function getExistingReceiptAgeSec(params: {
  status: string;
  processedAt?: string | Date | null;
  sentAt?: string | Date | null;
  receivedAt?: string | Date | null;
  updatedAt?: string | Date | null;
}): number | null {
  const referenceTime =
    params.status === "PROCESSING"
      ? (toEpochMilliseconds(params.processedAt) ??
        toEpochMilliseconds(params.updatedAt) ??
        toEpochMilliseconds(params.receivedAt))
      : params.status === "SENT"
        ? (toEpochMilliseconds(params.sentAt) ??
          toEpochMilliseconds(params.updatedAt) ??
          toEpochMilliseconds(params.receivedAt))
        : (toEpochMilliseconds(params.updatedAt) ??
          toEpochMilliseconds(params.receivedAt));

  if (!referenceTime) {
    return null;
  }

  return Math.max(0, Math.floor((Date.now() - referenceTime) / 1000));
}

function toISOStringFromUnixTimestamp(value: string | undefined): string {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue) || numericValue <= 0) {
    return new Date().toISOString();
  }

  return new Date(numericValue * 1000).toISOString();
}

function extractDeliveryStatusEvents(
  payload: WhatsAppMetaWebhookPayload
): DeliveryStatusWebhookEvent[] {
  const events: DeliveryStatusWebhookEvent[] = [];

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      for (const statusEvent of change.value?.statuses ?? []) {
        const providerMessageId = statusEvent.id?.trim();
        const providerStatus = statusEvent.status?.trim().toLowerCase();

        if (!providerMessageId) {
          continue;
        }

        if (
          providerStatus !== "sent" &&
          providerStatus !== "delivered" &&
          providerStatus !== "read" &&
          providerStatus !== "failed"
        ) {
          continue;
        }

        const firstError = statusEvent.errors?.[0];
        const error =
          providerStatus === "failed"
            ? firstError?.message?.trim() ||
              firstError?.details?.trim() ||
              firstError?.title?.trim() ||
              "WhatsApp delivery failed at provider"
            : null;

        events.push({
          providerMessageId,
          providerStatus,
          recipientId: statusEvent.recipient_id?.trim() || null,
          receivedAt: toISOStringFromUnixTimestamp(statusEvent.timestamp),
          error,
          errorCode:
            typeof firstError?.code === "number" ? firstError.code : null,
          errorTitle: firstError?.title?.trim() || null,
        });
      }
    }
  }

  return events;
}

function toRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, unknown>;
}

async function applyDeliveryStatusEvents(events: DeliveryStatusWebhookEvent[]) {
  let handled = 0;

  for (const event of events) {
    const delivery = await prisma.notificationDelivery.findFirst({
      where: {
        providerMessageId: event.providerMessageId,
      },
      select: {
        id: true,
        status: true,
        destination: true,
        meta: true,
      },
    });

    if (!delivery) {
      continue;
    }

    const mergedMeta = {
      ...toRecord(delivery.meta),
      providerStatus: event.providerStatus,
      providerStatusAt: event.receivedAt,
      providerStatusRecipientId: event.recipientId,
      providerStatusErrorCode: event.errorCode,
      providerStatusErrorTitle: event.errorTitle,
    };

    const isFailed = event.providerStatus === "failed";
    if (isFailed) {
      await prisma.notificationDelivery.update({
        where: {
          id: delivery.id,
        },
        data: {
          status: "FAILED",
          failedAt: new Date(event.receivedAt),
          error: event.error,
          meta: mergedMeta,
        },
      });
      handled += 1;
      continue;
    }

    if (delivery.status === "FAILED") {
      continue;
    }

    await prisma.notificationDelivery.update({
      where: {
        id: delivery.id,
      },
      data: {
        status: "SENT",
        sentAt: new Date(event.receivedAt),
        error: null,
        meta: mergedMeta,
      },
    });
    handled += 1;
  }

  return handled;
}

async function getLatestWeeklyAnalysisContext(params: {
  userId: string;
  canonicalPeriodKey: string;
}) {
  return prisma.notificationRun.findFirst({
    where: {
      userId: params.userId,
      notificationType: "weekly_digest",
      OR: [
        { periodKey: params.canonicalPeriodKey },
        {
          periodKey: {
            startsWith: `${params.canonicalPeriodKey}:manualretry:`,
          },
        },
      ],
    },
    orderBy: {
      createdAt: "desc",
    },
    select: {
      id: true,
      periodKey: true,
      notificationDeliveries: {
        orderBy: {
          createdAt: "desc",
        },
        take: 1,
        select: {
          id: true,
          periodKey: true,
          providerMessageId: true,
          destination: true,
        },
      },
    },
  });
}

async function resolveContextFromProviderMessageId(params: {
  providerMessageId: string;
}) {
  return prisma.notificationDelivery.findFirst({
    where: {
      providerMessageId: params.providerMessageId,
    },
    orderBy: {
      createdAt: "desc",
    },
    select: {
      id: true,
      periodKey: true,
      destination: true,
      notificationRun: {
        select: {
          id: true,
          userId: true,
          notificationType: true,
          periodKey: true,
        },
      },
    },
  });
}

function isWeeklyAnalysisPeriodCompatible(params: {
  canonicalPeriodKey: string;
  runtimePeriodKey: string | null | undefined;
}): boolean {
  return (
    params.runtimePeriodKey === params.canonicalPeriodKey ||
    params.runtimePeriodKey?.startsWith(
      `${params.canonicalPeriodKey}:manualretry:`
    ) === true
  );
}

function logProviderContextRejectedIntegrityCheck(params: {
  correlationId: string;
  ingestMode: WeeklyAnalysisInteractionIngestMode;
  canonicalPeriodKey: string;
  actionKey: string;
  sourceMessageId: string;
  contextMessageId: string;
  notificationRunId?: string | null;
  notificationDeliveryId?: string | null;
  runtimePeriodKey?: string | null;
  rejectReason: string;
}) {
  const logContext = {
    ...buildWebhookLogContext({
      stage: "provider_context_integrity_check",
      correlationId: params.correlationId,
      ingestMode: params.ingestMode,
      canonicalPeriodKey: params.canonicalPeriodKey,
      runtimePeriodKey: params.runtimePeriodKey ?? null,
      actionKey: params.actionKey,
      sourceMessageId: params.sourceMessageId,
      contextMessageId: params.contextMessageId,
      notificationRunId: params.notificationRunId,
      notificationDeliveryId: params.notificationDeliveryId,
    }),
    resolutionPath: "provider_context",
    rejectReason: params.rejectReason,
  };

  console.info(
    "weekly_analysis_provider_context_rejected_integrity_check",
    logContext
  );

  Sentry.captureMessage(
    "Weekly analysis provider context rejected by integrity check",
    {
      level: "warning",
      tags: {
        feature: "notifications-weekly-digest",
        component: "control-plane",
        stage: "provider_context_integrity_check",
      },
      extra: logContext,
    }
  );
}

function logProviderContextPhoneMismatch(params: {
  correlationId: string;
  ingestMode: WeeklyAnalysisInteractionIngestMode;
  canonicalPeriodKey: string;
  runtimePeriodKey: string;
  actionKey: string;
  sourceMessageId: string;
  contextMessageId: string;
  notificationRunId: string;
  notificationDeliveryId: string;
  inboundPhoneE164: string;
  deliveryDestination: string | null;
  accepted: boolean;
}) {
  const normalizedDeliveryDestination = normalizeIncomingPhone(
    params.deliveryDestination
  );
  const logContext = {
    ...buildWebhookLogContext({
      stage: params.accepted
        ? "provider_context_accepted"
        : "provider_context_phone_mismatch",
      correlationId: params.correlationId,
      ingestMode: params.ingestMode,
      canonicalPeriodKey: params.canonicalPeriodKey,
      runtimePeriodKey: params.runtimePeriodKey,
      actionKey: params.actionKey,
      sourceMessageId: params.sourceMessageId,
      contextMessageId: params.contextMessageId,
      notificationRunId: params.notificationRunId,
      notificationDeliveryId: params.notificationDeliveryId,
    }),
    resolutionPath: "provider_context",
    phoneMismatch: true,
    inboundPhoneRef: hashNotificationRef(params.inboundPhoneE164),
    deliveryDestinationRef: params.deliveryDestination
      ? hashNotificationRef(
          normalizedDeliveryDestination ?? params.deliveryDestination
        )
      : null,
  };

  console.info(
    params.accepted
      ? "weekly_analysis_provider_context_accepted_with_phone_mismatch"
      : "weekly_analysis_provider_context_phone_mismatch_observed",
    logContext
  );

  if (params.accepted) {
    Sentry.captureMessage(
      "Weekly analysis provider context accepted with phone mismatch",
      {
        level: "warning",
        tags: {
          feature: "notifications-weekly-digest",
          component: "control-plane",
          stage: "provider_context_accepted",
        },
        extra: logContext,
      }
    );
  }
}

async function resolveByContextMessageId(params: {
  event: QuickReplyWebhookEvent;
  correlationId: string;
  ingestMode: WeeklyAnalysisInteractionIngestMode;
}): Promise<{
  userId: string;
  notificationRunId: string;
  notificationDeliveryId: string;
  runtimePeriodKey: string;
  providerMessageId: string;
  phoneMismatch: boolean;
} | null> {
  if (!params.event.contextMessageId) {
    return null;
  }

  const contextDelivery = await resolveContextFromProviderMessageId({
    providerMessageId: params.event.contextMessageId,
  });

  if (!contextDelivery?.notificationRun) {
    logProviderContextRejectedIntegrityCheck({
      correlationId: params.correlationId,
      ingestMode: params.ingestMode,
      canonicalPeriodKey: params.event.canonicalPeriodKey,
      actionKey: params.event.actionKey,
      sourceMessageId: params.event.sourceMessageId,
      contextMessageId: params.event.contextMessageId,
      notificationDeliveryId: contextDelivery?.id ?? null,
      runtimePeriodKey: contextDelivery?.periodKey ?? null,
      rejectReason: "missing_notification_run",
    });
    return null;
  }

  const runtimePeriodKey = contextDelivery.notificationRun.periodKey;
  if (contextDelivery.notificationRun.notificationType !== "weekly_digest") {
    logProviderContextRejectedIntegrityCheck({
      correlationId: params.correlationId,
      ingestMode: params.ingestMode,
      canonicalPeriodKey: params.event.canonicalPeriodKey,
      actionKey: params.event.actionKey,
      sourceMessageId: params.event.sourceMessageId,
      contextMessageId: params.event.contextMessageId,
      notificationRunId: contextDelivery.notificationRun.id,
      notificationDeliveryId: contextDelivery.id,
      runtimePeriodKey,
      rejectReason: "notification_type_mismatch",
    });
    return null;
  }

  if (
    !isWeeklyAnalysisPeriodCompatible({
      canonicalPeriodKey: params.event.canonicalPeriodKey,
      runtimePeriodKey,
    })
  ) {
    logProviderContextRejectedIntegrityCheck({
      correlationId: params.correlationId,
      ingestMode: params.ingestMode,
      canonicalPeriodKey: params.event.canonicalPeriodKey,
      actionKey: params.event.actionKey,
      sourceMessageId: params.event.sourceMessageId,
      contextMessageId: params.event.contextMessageId,
      notificationRunId: contextDelivery.notificationRun.id,
      notificationDeliveryId: contextDelivery.id,
      runtimePeriodKey,
      rejectReason: "period_key_mismatch",
    });
    return null;
  }

  const normalizedDeliveryDestination = normalizeIncomingPhone(
    contextDelivery.destination
  );
  const phoneMismatch =
    normalizedDeliveryDestination !== params.event.phoneE164;
  if (phoneMismatch) {
    logProviderContextPhoneMismatch({
      correlationId: params.correlationId,
      ingestMode: params.ingestMode,
      canonicalPeriodKey: params.event.canonicalPeriodKey,
      runtimePeriodKey,
      actionKey: params.event.actionKey,
      sourceMessageId: params.event.sourceMessageId,
      contextMessageId: params.event.contextMessageId,
      notificationRunId: contextDelivery.notificationRun.id,
      notificationDeliveryId: contextDelivery.id,
      inboundPhoneE164: params.event.phoneE164,
      deliveryDestination: contextDelivery.destination,
      accepted: false,
    });
    logProviderContextPhoneMismatch({
      correlationId: params.correlationId,
      ingestMode: params.ingestMode,
      canonicalPeriodKey: params.event.canonicalPeriodKey,
      runtimePeriodKey,
      actionKey: params.event.actionKey,
      sourceMessageId: params.event.sourceMessageId,
      contextMessageId: params.event.contextMessageId,
      notificationRunId: contextDelivery.notificationRun.id,
      notificationDeliveryId: contextDelivery.id,
      inboundPhoneE164: params.event.phoneE164,
      deliveryDestination: contextDelivery.destination,
      accepted: true,
    });
  }

  return {
    userId: contextDelivery.notificationRun.userId,
    notificationRunId: contextDelivery.notificationRun.id,
    notificationDeliveryId: contextDelivery.id,
    runtimePeriodKey,
    providerMessageId: params.event.contextMessageId,
    phoneMismatch,
  };
}

function buildWebhookLogContext(params: {
  stage: string;
  correlationId: string;
  ingestMode: WeeklyAnalysisInteractionIngestMode;
  userId?: string | null;
  canonicalPeriodKey?: string | null;
  runtimePeriodKey?: string | null;
  actionKey?: string | null;
  receiptId?: string | null;
  notificationRunId?: string | null;
  notificationDeliveryId?: string | null;
  providerMessageId?: string | null;
  sourceMessageId?: string | null;
  contextMessageId?: string | null;
  failureClass?: string | null;
}) {
  return {
    feature: "notifications-weekly-digest",
    component: "control-plane",
    stage: params.stage,
    correlationId: params.correlationId,
    ingestMode: params.ingestMode,
    ...(params.userId ? { userRef: hashNotificationRef(params.userId) } : {}),
    ...(params.canonicalPeriodKey
      ? { canonicalPeriodKey: params.canonicalPeriodKey }
      : {}),
    ...(params.runtimePeriodKey
      ? { runtimePeriodKey: params.runtimePeriodKey }
      : {}),
    ...(params.actionKey ? { actionKey: params.actionKey } : {}),
    ...(params.receiptId
      ? { receiptRef: hashNotificationRef(params.receiptId) }
      : {}),
    ...(params.notificationRunId
      ? { notificationRunRef: hashNotificationRef(params.notificationRunId) }
      : {}),
    ...(params.notificationDeliveryId
      ? {
          notificationDeliveryRef: hashNotificationRef(
            params.notificationDeliveryId
          ),
        }
      : {}),
    ...(params.providerMessageId
      ? { providerMessageHandle: hashNotificationRef(params.providerMessageId) }
      : {}),
    ...(params.sourceMessageId
      ? { sourceMessageHandle: hashNotificationRef(params.sourceMessageId) }
      : {}),
    ...(params.contextMessageId
      ? { contextMessageHandle: hashNotificationRef(params.contextMessageId) }
      : {}),
    ...(params.failureClass ? { failureClass: params.failureClass } : {}),
  };
}

function logQuickReplyIgnored(params: {
  correlationId: string;
  ingestMode: WeeklyAnalysisInteractionIngestMode;
  ignoreReason: Exclude<
    QuickReplyIgnoreReason,
    "unsupported_or_missing_quick_reply"
  >;
  existingReceiptStatus?: string;
  existingReceiptAgeSec?: number | null;
  canonicalPeriodKey: string;
  contextResolutionPath?:
    | "provider_context"
    | "period_runtime"
    | "phone_fallback"
    | null;
  actionKey: string;
  sourceMessageId: string;
  contextMessageId: string | null;
}) {
  console.info("weekly_analysis_quick_reply_ignored", {
    ...buildWebhookLogContext({
      stage: "webhook_dedupe_guard",
      correlationId: params.correlationId,
      ingestMode: params.ingestMode,
      canonicalPeriodKey: params.canonicalPeriodKey,
      actionKey: params.actionKey,
      sourceMessageId: params.sourceMessageId,
      contextMessageId: params.contextMessageId,
    }),
    ignoreReason: params.ignoreReason,
    ...(params.existingReceiptStatus
      ? { existingReceiptStatus: params.existingReceiptStatus }
      : {}),
    ...(typeof params.existingReceiptAgeSec !== "undefined"
      ? { existingReceiptAgeSec: params.existingReceiptAgeSec }
      : {}),
    canonicalPeriodKey: params.canonicalPeriodKey,
    ...(typeof params.contextResolutionPath !== "undefined"
      ? { contextResolutionPath: params.contextResolutionPath }
      : {}),
    correlationId: params.correlationId,
  });

  Sentry.captureMessage("Weekly analysis quick reply ignored by dedupe guard", {
    level: "info",
    tags: {
      feature: "notifications-weekly-digest",
      component: "control-plane",
      stage: "webhook_dedupe_guard",
      ignore_reason: params.ignoreReason,
    },
    extra: {
      correlationId: params.correlationId,
      ingestMode: params.ingestMode,
      canonicalPeriodKey: params.canonicalPeriodKey,
      ...(params.existingReceiptStatus
        ? { existingReceiptStatus: params.existingReceiptStatus }
        : {}),
      ...(typeof params.existingReceiptAgeSec !== "undefined"
        ? { existingReceiptAgeSec: params.existingReceiptAgeSec }
        : {}),
      ...(typeof params.contextResolutionPath !== "undefined"
        ? { contextResolutionPath: params.contextResolutionPath }
        : {}),
    },
  });
}

function logMissingContextMessageId(params: {
  correlationId: string;
  ingestMode: WeeklyAnalysisInteractionIngestMode;
  canonicalPeriodKey: string;
  actionKey: string;
  sourceMessageId: string;
  contextResolutionPath:
    | "provider_context"
    | "period_runtime"
    | "phone_fallback"
    | null;
  userId?: string | null;
  notificationRunId?: string | null;
  notificationDeliveryId?: string | null;
}) {
  const logContext = buildWebhookLogContext({
    stage: "webhook_context_missing",
    correlationId: params.correlationId,
    ingestMode: params.ingestMode,
    userId: params.userId,
    canonicalPeriodKey: params.canonicalPeriodKey,
    actionKey: params.actionKey,
    sourceMessageId: params.sourceMessageId,
    notificationRunId: params.notificationRunId,
    notificationDeliveryId: params.notificationDeliveryId,
  });

  console.info("weekly_analysis_quick_reply_context_missing", {
    ...logContext,
    hasContextMessageId: false,
    contextResolutionPath: params.contextResolutionPath,
  });

  Sentry.captureMessage("Weekly analysis quick reply context message missing", {
    level: "info",
    tags: {
      feature: "notifications-weekly-digest",
      component: "control-plane",
      stage: "webhook_context_missing",
    },
    extra: {
      correlationId: params.correlationId,
      ingestMode: params.ingestMode,
      canonicalPeriodKey: params.canonicalPeriodKey,
      contextResolutionPath: params.contextResolutionPath,
      ...(params.userId ? { userRef: hashNotificationRef(params.userId) } : {}),
      ...(params.notificationRunId
        ? { notificationRunRef: hashNotificationRef(params.notificationRunId) }
        : {}),
      ...(params.notificationDeliveryId
        ? {
            notificationDeliveryRef: hashNotificationRef(
              params.notificationDeliveryId
            ),
          }
        : {}),
      sourceMessageHandle: hashNotificationRef(params.sourceMessageId),
    },
  });
}

export async function ingestWeeklyAnalysisInteractionPayload(params: {
  payload: WhatsAppMetaWebhookPayload;
  correlationId?: string;
  ingestMode: WeeklyAnalysisInteractionIngestMode;
}): Promise<WeeklyAnalysisInteractionIngestResponse> {
  const correlationId = params.correlationId ?? randomUUID();
  const deliveryStatusEvents = extractDeliveryStatusEvents(params.payload);
  const handledStatuses = await applyDeliveryStatusEvents(deliveryStatusEvents);
  const event = extractQuickReplyEvent(params.payload);

  if (!event && handledStatuses === 0) {
    Sentry.captureMessage(
      "Weekly analysis quick reply ignored during extraction",
      {
        level: "info",
        tags: {
          feature: "notifications-weekly-digest",
          component: "control-plane",
          stage: "webhook_quick_reply_extraction",
        },
        extra: {
          correlationId,
          ingestMode: params.ingestMode,
          ignoreReason: "unsupported_or_missing_quick_reply",
        },
      }
    );

    return {
      success: true,
      ignored: true,
      ignoreReason: "unsupported_or_missing_quick_reply",
      statusesHandled: 0,
      correlationId,
    };
  }

  if (!event) {
    return {
      success: true,
      statusesHandled: handledStatuses,
      correlationId,
    };
  }

  console.info("weekly_analysis_quick_reply_extracted", {
    ...buildWebhookLogContext({
      stage: "webhook_quick_reply_extraction",
      correlationId,
      ingestMode: params.ingestMode,
      canonicalPeriodKey: event.canonicalPeriodKey,
      actionKey: event.actionKey,
      sourceMessageId: event.sourceMessageId,
      contextMessageId: event.contextMessageId,
    }),
    messageType: event.extractedMessageType,
    actionKey: event.actionKey,
    hasContextMessageId: Boolean(event.contextMessageId),
  });

  console.info(
    "weekly_analysis_webhook_received",
    buildWebhookLogContext({
      stage: "webhook_received",
      correlationId,
      ingestMode: params.ingestMode,
      canonicalPeriodKey: event.canonicalPeriodKey,
      actionKey: event.actionKey,
      sourceMessageId: event.sourceMessageId,
      contextMessageId: event.contextMessageId,
    })
  );

  let resolvedUserId: string | null = null;
  let resolvedRunId: string | null = null;
  let resolvedDeliveryId: string | null = null;
  let resolvedRuntimePeriodKey: string | null = null;
  let resolvedProviderMessageId: string | null = null;
  let contextResolutionPath:
    | "provider_context"
    | "period_runtime"
    | "phone_fallback"
    | null = null;
  let providerContextPhoneMismatch = false;

  if (event.contextMessageId) {
    const providerContext = await resolveByContextMessageId({
      event,
      correlationId,
      ingestMode: params.ingestMode,
    });

    if (providerContext) {
      resolvedUserId = providerContext.userId;
      resolvedRunId = providerContext.notificationRunId;
      resolvedDeliveryId = providerContext.notificationDeliveryId;
      resolvedRuntimePeriodKey = providerContext.runtimePeriodKey;
      resolvedProviderMessageId = providerContext.providerMessageId;
      contextResolutionPath = "provider_context";
      providerContextPhoneMismatch = providerContext.phoneMismatch;
    }
  }

  if (!resolvedUserId) {
    const user = await prisma.user.findFirst({
      where: {
        phone: event.phoneE164,
      },
      select: {
        id: true,
      },
    });

    if (!user) {
      logQuickReplyIgnored({
        correlationId,
        ingestMode: params.ingestMode,
        ignoreReason: "user_not_resolved",
        canonicalPeriodKey: event.canonicalPeriodKey,
        actionKey: event.actionKey,
        sourceMessageId: event.sourceMessageId,
        contextMessageId: event.contextMessageId,
      });
      return {
        success: true,
        ignored: true,
        statusesHandled: handledStatuses,
        ignoreReason: "user_not_resolved",
        correlationId,
      };
    }

    resolvedUserId = user.id;

    const periodContext = await getLatestWeeklyAnalysisContext({
      userId: user.id,
      canonicalPeriodKey: event.canonicalPeriodKey,
    });
    const periodDelivery = periodContext?.notificationDeliveries[0];

    if (periodContext && periodDelivery) {
      resolvedRunId = periodContext.id;
      resolvedDeliveryId = periodDelivery.id;
      resolvedRuntimePeriodKey = periodContext.periodKey;
      resolvedProviderMessageId = periodDelivery.providerMessageId ?? null;
      contextResolutionPath = "period_runtime";
    }
  }

  if (!resolvedRunId || !resolvedDeliveryId || !resolvedRuntimePeriodKey) {
    if (!resolvedUserId) {
      logQuickReplyIgnored({
        correlationId,
        ingestMode: params.ingestMode,
        ignoreReason: "user_not_resolved",
        canonicalPeriodKey: event.canonicalPeriodKey,
        actionKey: event.actionKey,
        sourceMessageId: event.sourceMessageId,
        contextMessageId: event.contextMessageId,
      });
      return {
        success: true,
        ignored: true,
        statusesHandled: handledStatuses,
        ignoreReason: "user_not_resolved",
        correlationId,
      };
    }

    const fallbackContext = await prisma.notificationRun.findFirst({
      where: {
        userId: resolvedUserId,
        notificationType: "weekly_digest",
        OR: [
          { periodKey: event.canonicalPeriodKey },
          {
            periodKey: {
              startsWith: `${event.canonicalPeriodKey}:manualretry:`,
            },
          },
        ],
      },
      orderBy: {
        createdAt: "desc",
      },
      select: {
        id: true,
        periodKey: true,
        notificationDeliveries: {
          orderBy: {
            createdAt: "desc",
          },
          take: 1,
          select: {
            id: true,
            providerMessageId: true,
          },
        },
      },
    });

    const fallbackDelivery = fallbackContext?.notificationDeliveries[0];
    if (!fallbackContext || !fallbackDelivery) {
      logQuickReplyIgnored({
        correlationId,
        ingestMode: params.ingestMode,
        ignoreReason: "context_not_resolved",
        canonicalPeriodKey: event.canonicalPeriodKey,
        actionKey: event.actionKey,
        sourceMessageId: event.sourceMessageId,
        contextMessageId: event.contextMessageId,
      });
      return {
        success: true,
        ignored: true,
        statusesHandled: handledStatuses,
        ignoreReason: "context_not_resolved",
        correlationId,
      };
    }

    resolvedRunId = fallbackContext.id;
    resolvedDeliveryId = fallbackDelivery.id;
    resolvedRuntimePeriodKey = fallbackContext.periodKey;
    resolvedProviderMessageId = fallbackDelivery.providerMessageId ?? null;
    contextResolutionPath = "phone_fallback";
  }

  const processingStaleThresholdSec = getProcessingStaleThresholdSec();
  const pendingStaleThresholdSec = getPendingStaleThresholdSec();
  const existingReceipt =
    await prismaNotificationInteractionReceiptRepository.findByUserPeriodAction(
      {
        userId: resolvedUserId,
        periodKey: resolvedRuntimePeriodKey,
        actionKey: event.actionKey,
      }
    );

  let recoveredFromStaleProcessing = false;
  let recoveredFromStalePending = false;
  if (existingReceipt) {
    const existingReceiptAgeSec = getExistingReceiptAgeSec(existingReceipt);
    const isStaleProcessingReceipt =
      existingReceipt.status === "PROCESSING" &&
      existingReceiptAgeSec !== null &&
      existingReceiptAgeSec > processingStaleThresholdSec;
    const isStalePendingReceipt =
      existingReceipt.status === "PENDING" &&
      existingReceiptAgeSec !== null &&
      existingReceiptAgeSec > pendingStaleThresholdSec;

    if (isStaleProcessingReceipt) {
      recoveredFromStaleProcessing = true;
    } else if (isStalePendingReceipt) {
      recoveredFromStalePending = true;
    } else if (
      existingReceipt.status === "SENT" ||
      existingReceipt.status === "PENDING" ||
      existingReceipt.status === "PROCESSING"
    ) {
      const ignoreReason: Exclude<
        QuickReplyIgnoreReason,
        "unsupported_or_missing_quick_reply"
      > =
        existingReceipt.status === "SENT"
          ? "already_sent_for_period"
          : existingReceipt.status === "PENDING"
            ? "already_pending"
            : "already_processing_recent";

      logQuickReplyIgnored({
        correlationId,
        ingestMode: params.ingestMode,
        ignoreReason,
        existingReceiptStatus: existingReceipt.status,
        existingReceiptAgeSec,
        canonicalPeriodKey: event.canonicalPeriodKey,
        contextResolutionPath,
        actionKey: event.actionKey,
        sourceMessageId: event.sourceMessageId,
        contextMessageId: event.contextMessageId,
      });

      return {
        success: true,
        ignored: true,
        statusesHandled: handledStatuses,
        ignoreReason,
        correlationId,
      };
    }
  }

  const receipt =
    await prismaNotificationInteractionReceiptRepository.upsertPendingReceipt({
      userId: resolvedUserId,
      notificationRunId: resolvedRunId,
      notificationDeliveryId: resolvedDeliveryId,
      sourceMessageId: event.sourceMessageId,
      replyMessageId: event.replyMessageId,
      periodKey: resolvedRuntimePeriodKey,
      actionKey: event.actionKey,
      meta: {
        source:
          params.ingestMode === "replay_local" ? "replay_local" : "webhook",
        ingestMode: params.ingestMode,
        buttonLabel: event.buttonLabel,
        receivedAt: event.receivedAt,
        contextMessageId: event.contextMessageId,
        contextResolutionPath,
        canonicalPeriodKey: event.canonicalPeriodKey,
        runtimePeriodKey: resolvedRuntimePeriodKey,
        phoneE164: event.phoneE164,
        ...(providerContextPhoneMismatch
          ? { providerContextPhoneMismatch: true }
          : {}),
        ...(recoveredFromStaleProcessing
          ? { recoveredFromStaleProcessing: true }
          : {}),
        ...(recoveredFromStalePending
          ? { recoveredFromStalePending: true }
          : {}),
      },
      receivedAt: event.receivedAt,
    });

  if (recoveredFromStaleProcessing) {
    console.info(
      "weekly_analysis_quick_reply_recovered_from_stale_processing",
      {
        ...buildWebhookLogContext({
          stage: "webhook_dedupe_guard",
          correlationId,
          ingestMode: params.ingestMode,
          canonicalPeriodKey: event.canonicalPeriodKey,
          runtimePeriodKey: resolvedRuntimePeriodKey,
          actionKey: event.actionKey,
          receiptId: receipt.id,
          sourceMessageId: event.sourceMessageId,
          contextMessageId: event.contextMessageId,
        }),
        contextResolutionPath,
        recoveredFromStaleProcessing: true,
      }
    );
  }

  if (recoveredFromStalePending) {
    console.info("weekly_analysis_quick_reply_recovered_from_stale_pending", {
      ...buildWebhookLogContext({
        stage: "webhook_dedupe_guard",
        correlationId,
        ingestMode: params.ingestMode,
        canonicalPeriodKey: event.canonicalPeriodKey,
        runtimePeriodKey: resolvedRuntimePeriodKey,
        actionKey: event.actionKey,
        receiptId: receipt.id,
        sourceMessageId: event.sourceMessageId,
        contextMessageId: event.contextMessageId,
      }),
      contextResolutionPath,
      recoveredFromStalePending: true,
    });
  }

  console.info("weekly_analysis_context_resolved", {
    ...buildWebhookLogContext({
      stage: "context_resolved",
      correlationId,
      ingestMode: params.ingestMode,
      userId: resolvedUserId,
      canonicalPeriodKey: event.canonicalPeriodKey,
      runtimePeriodKey: resolvedRuntimePeriodKey,
      actionKey: event.actionKey,
      receiptId: receipt.id,
      notificationRunId: resolvedRunId,
      notificationDeliveryId: resolvedDeliveryId,
      providerMessageId: resolvedProviderMessageId,
      sourceMessageId: event.sourceMessageId,
      contextMessageId: event.contextMessageId,
    }),
    contextResolutionPath,
    recoveredFromStaleProcessing,
    recoveredFromStalePending,
  });

  if (!event.contextMessageId) {
    logMissingContextMessageId({
      correlationId,
      ingestMode: params.ingestMode,
      canonicalPeriodKey: event.canonicalPeriodKey,
      actionKey: event.actionKey,
      sourceMessageId: event.sourceMessageId,
      contextResolutionPath,
      userId: resolvedUserId,
      notificationRunId: resolvedRunId,
      notificationDeliveryId: resolvedDeliveryId,
    });
  }

  await inngest.send({
    name: "notifications/whatsapp.interaction.received",
    data: {
      sourceMessageId: event.sourceMessageId,
      replyMessageId: event.replyMessageId,
      contextMessageId: event.contextMessageId,
      phoneE164: event.phoneE164,
      actionKey: event.actionKey,
      canonicalPeriodKey: event.canonicalPeriodKey,
      buttonLabel: event.buttonLabel,
      extractedMessageType: event.extractedMessageType,
      receivedAt: event.receivedAt,
      correlationId,
      receiptId: receipt.id,
      notificationRunId: resolvedRunId,
      notificationDeliveryId: resolvedDeliveryId,
      runtimePeriodKey: resolvedRuntimePeriodKey,
      ingestMode: params.ingestMode,
    },
  });

  console.info(
    "weekly_analysis_event_enqueued",
    buildWebhookLogContext({
      stage: "event_enqueued",
      correlationId,
      ingestMode: params.ingestMode,
      userId: resolvedUserId,
      canonicalPeriodKey: event.canonicalPeriodKey,
      runtimePeriodKey: resolvedRuntimePeriodKey,
      actionKey: event.actionKey,
      receiptId: receipt.id,
      notificationRunId: resolvedRunId,
      notificationDeliveryId: resolvedDeliveryId,
      providerMessageId: resolvedProviderMessageId,
      sourceMessageId: event.sourceMessageId,
      contextMessageId: event.contextMessageId,
    })
  );

  return {
    success: true,
    statusesHandled: handledStatuses,
    correlationId,
  };
}
