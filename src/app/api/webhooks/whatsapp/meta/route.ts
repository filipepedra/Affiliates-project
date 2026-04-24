import { createHmac, randomUUID, timingSafeEqual } from "crypto";
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { inngest } from "@/inngest/client";
import { prisma } from "@/lib/prisma";
import { normalizePhone } from "@/lib/notifications/phone-resolver";
import { parseWeeklyAnalysisQuickReplyActionKey } from "@/lib/notifications/control-plane/weekly-analysis-flow";
import { prismaNotificationInteractionReceiptRepository } from "@/lib/notifications/adapters/prisma/notification-interaction-receipt-repository";
import { hashNotificationRef } from "@/lib/notifications/observability";

type WhatsAppMetaWebhookChangeValue = {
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

type WhatsAppMetaWebhookPayload = {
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
  receivedAt: string;
};

type DeliveryStatusWebhookEvent = {
  providerMessageId: string;
  providerStatus: "sent" | "delivered" | "read" | "failed";
  recipientId: string | null;
  receivedAt: string;
  error: string | null;
  errorCode: number | null;
  errorTitle: string | null;
};

function getVerifyToken(): string {
  const value = process.env.WHATSAPP_META_WEBHOOK_VERIFY_TOKEN?.trim();
  if (!value) {
    throw new Error("WHATSAPP_META_WEBHOOK_VERIFY_TOKEN is missing.");
  }

  return value;
}

function getAppSecret(): string {
  const value = process.env.WHATSAPP_META_APP_SECRET?.trim();
  if (!value) {
    throw new Error("WHATSAPP_META_APP_SECRET is missing.");
  }

  return value;
}

function normalizeIncomingPhone(raw: string | null | undefined): string | null {
  if (!raw?.trim()) {
    return null;
  }

  const candidate = raw.trim().startsWith("+") ? raw.trim() : `+${raw.trim()}`;
  const normalized = normalizePhone(candidate);
  return normalized.status === "normalized" ? normalized.phoneE164 : null;
}

function verifyMetaWebhookSignature(
  rawBody: string,
  headerValue: string | null
) {
  const secret = getAppSecret();

  if (!headerValue?.trim()) {
    throw new Error("Missing X-Hub-Signature-256 header.");
  }

  const expected = `sha256=${createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex")}`;
  const provided = headerValue.trim();
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(provided);

  if (
    expectedBuffer.length !== providedBuffer.length ||
    !timingSafeEqual(expectedBuffer, providedBuffer)
  ) {
    throw new Error("Invalid Meta webhook signature.");
  }
}

function extractQuickReplyEvent(
  payload: WhatsAppMetaWebhookPayload
): QuickReplyWebhookEvent | null {
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const changeValue = change.value;
      for (const message of changeValue?.messages ?? []) {
        if (!message || message.type !== "interactive") {
          continue;
        }

        const buttonReply = message.interactive?.button_reply;
        if (!buttonReply?.id) {
          continue;
        }

        const actionKey = buttonReply.id.trim();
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
          buttonLabel: buttonReply.title?.trim() || null,
          canonicalPeriodKey: parsedAction.periodKey,
          receivedAt: new Date().toISOString(),
        };
      }
    }
  }

  return null;
}

export function classifyWebhookFailureClass(error: unknown): string {
  const message =
    error instanceof Error ? error.message.toLowerCase() : String(error);

  if (/signature|verify/.test(message)) {
    return "signature_verification_failed";
  }
  if (/user/.test(message) && /resolve/.test(message)) {
    return "user_resolution_failed";
  }
  if (/context/.test(message)) {
    return "context_resolution_failed";
  }
  if (/enqueue|inngest/.test(message)) {
    return "event_enqueue_failed";
  }
  return "webhook_processing_failed";
}

function isSignatureVerificationError(error: unknown): boolean {
  const message =
    error instanceof Error ? error.message.toLowerCase() : String(error);
  return /signature|verify/.test(message);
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
          periodKey: true,
        },
      },
    },
  });
}

function buildWebhookLogContext(params: {
  stage: string;
  correlationId: string;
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

export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const verifyToken = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  if (mode === "subscribe" && verifyToken === getVerifyToken() && challenge) {
    return new Response(challenge, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
      },
    });
  }

  return new Response("Forbidden", { status: 403 });
}

export async function POST(request: Request) {
  const correlationId = randomUUID();

  try {
    const rawBody = await request.text();
    verifyMetaWebhookSignature(
      rawBody,
      request.headers.get("x-hub-signature-256")
    );

    const body = JSON.parse(rawBody) as WhatsAppMetaWebhookPayload;
    const deliveryStatusEvents = extractDeliveryStatusEvents(body);
    const handledStatuses =
      await applyDeliveryStatusEvents(deliveryStatusEvents);
    const event = extractQuickReplyEvent(body);

    if (!event && handledStatuses === 0) {
      return NextResponse.json({ success: true, ignored: true });
    }

    if (!event) {
      return NextResponse.json({
        success: true,
        statusesHandled: handledStatuses,
      });
    }

    console.info(
      "weekly_analysis_webhook_received",
      buildWebhookLogContext({
        stage: "webhook_received",
        correlationId,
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

    if (event.contextMessageId) {
      const contextDelivery = await resolveContextFromProviderMessageId({
        providerMessageId: event.contextMessageId,
      });

      if (
        contextDelivery?.notificationRun &&
        contextDelivery.destination === event.phoneE164
      ) {
        resolvedUserId = contextDelivery.notificationRun.userId;
        resolvedRunId = contextDelivery.notificationRun.id;
        resolvedDeliveryId = contextDelivery.id;
        resolvedRuntimePeriodKey = contextDelivery.notificationRun.periodKey;
        resolvedProviderMessageId = event.contextMessageId;
        contextResolutionPath = "provider_context";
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
        throw new Error("Webhook quick reply could not be resolved to a user.");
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
        throw new Error("Webhook quick reply could not be resolved to a user.");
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
        throw new Error(
          "Webhook quick reply could not find the weekly analysis context."
        );
      }

      resolvedRunId = fallbackContext.id;
      resolvedDeliveryId = fallbackDelivery.id;
      resolvedRuntimePeriodKey = fallbackContext.periodKey;
      resolvedProviderMessageId = fallbackDelivery.providerMessageId ?? null;
      contextResolutionPath = "phone_fallback";
    }

    const existingReceipt =
      await prismaNotificationInteractionReceiptRepository.findByUserPeriodAction(
        {
          userId: resolvedUserId,
          periodKey: event.canonicalPeriodKey,
          actionKey: event.actionKey,
        }
      );

    if (
      existingReceipt?.status === "SENT" ||
      existingReceipt?.status === "PROCESSING" ||
      existingReceipt?.status === "PENDING"
    ) {
      return NextResponse.json({
        success: true,
        ignored: true,
        statusesHandled: handledStatuses,
      });
    }

    const receipt =
      await prismaNotificationInteractionReceiptRepository.upsertPendingReceipt(
        {
          userId: resolvedUserId,
          notificationRunId: resolvedRunId,
          notificationDeliveryId: resolvedDeliveryId,
          sourceMessageId: event.sourceMessageId,
          replyMessageId: event.replyMessageId,
          periodKey: event.canonicalPeriodKey,
          actionKey: event.actionKey,
          meta: {
            source: "webhook",
            buttonLabel: event.buttonLabel,
            receivedAt: event.receivedAt,
            contextMessageId: event.contextMessageId,
            contextResolutionPath,
            canonicalPeriodKey: event.canonicalPeriodKey,
            runtimePeriodKey: resolvedRuntimePeriodKey,
          },
          receivedAt: event.receivedAt,
        }
      );

    console.info("weekly_analysis_context_resolved", {
      ...buildWebhookLogContext({
        stage: "context_resolved",
        correlationId,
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
    });

    await inngest.send({
      name: "notifications/whatsapp.interaction.received",
      data: {
        sourceMessageId: event.sourceMessageId,
        replyMessageId: event.replyMessageId,
        contextMessageId: event.contextMessageId,
        actionKey: event.actionKey,
        canonicalPeriodKey: event.canonicalPeriodKey,
        buttonLabel: event.buttonLabel,
        receivedAt: event.receivedAt,
        correlationId,
        receiptId: receipt.id,
        notificationRunId: resolvedRunId,
        notificationDeliveryId: resolvedDeliveryId,
        runtimePeriodKey: resolvedRuntimePeriodKey,
      },
    });

    console.info(
      "weekly_analysis_event_enqueued",
      buildWebhookLogContext({
        stage: "event_enqueued",
        correlationId,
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

    return NextResponse.json({
      success: true,
      statusesHandled: handledStatuses,
      correlationId,
    });
  } catch (error) {
    const failureClass = classifyWebhookFailureClass(error);
    Sentry.captureException(error, {
      tags: {
        feature: "notifications-weekly-digest",
        component: "control-plane",
        stage: "webhook_context_resolution",
        failure_class: failureClass,
      },
      extra: {
        correlationId,
      },
    });

    const responseStatus = isSignatureVerificationError(error) ? 401 : 500;

    return NextResponse.json(
      {
        success: false,
        error:
          responseStatus === 401
            ? "Webhook signature verification failed."
            : "Webhook processing failed.",
        correlationId,
      },
      { status: responseStatus }
    );
  }
}
