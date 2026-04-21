import { createHmac, timingSafeEqual } from "crypto";
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { inngest } from "@/inngest/client";
import { prisma } from "@/lib/prisma";
import { normalizePhone } from "@/lib/notifications/phone-resolver";
import {
  parseWeeklyAnalysisQuickReplyActionKey,
} from "@/lib/notifications/control-plane/weekly-analysis-flow";
import { prismaNotificationInteractionReceiptRepository } from "@/lib/notifications/adapters/prisma/notification-interaction-receipt-repository";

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
    interactive?: {
      type?: string;
      button_reply?: {
        id?: string;
        title?: string;
      };
    };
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
  phoneE164: string;
  actionKey: string;
  buttonLabel: string | null;
  receivedAt: string;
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

function verifyMetaWebhookSignature(rawBody: string, headerValue: string | null) {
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
  const changeValue = payload.entry?.[0]?.changes?.[0]?.value;
  const message = changeValue?.messages?.[0];

  if (!message || message.type !== "interactive") {
    return null;
  }

  const buttonReply = message.interactive?.button_reply;
  if (!buttonReply?.id) {
    return null;
  }

  const actionKey = buttonReply.id.trim();
  const parsedAction = parseWeeklyAnalysisQuickReplyActionKey(actionKey);
  if (!parsedAction) {
    return null;
  }

  const phoneE164 = normalizeIncomingPhone(
    message.from ?? changeValue?.contacts?.[0]?.wa_id
  );
  if (!phoneE164) {
    return null;
  }

  if (!message.id) {
    return null;
  }

  return {
    sourceMessageId: message.id,
    replyMessageId: message.id,
    phoneE164,
    actionKey,
    buttonLabel: buttonReply.title?.trim() || null,
    receivedAt: new Date().toISOString(),
  };
}

async function getLatestWeeklyAnalysisContext(params: {
  userId: string;
  periodKey: string;
}) {
  return prisma.notificationRun.findFirst({
    where: {
      userId: params.userId,
      notificationType: "weekly_digest",
      periodKey: params.periodKey,
    },
    orderBy: {
      createdAt: "desc",
    },
    select: {
      id: true,
      notificationDeliveries: {
        orderBy: {
          createdAt: "desc",
        },
        take: 1,
        select: {
          id: true,
        },
      },
    },
  });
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
  try {
    const rawBody = await request.text();
    verifyMetaWebhookSignature(
      rawBody,
      request.headers.get("x-hub-signature-256")
    );

    const body = JSON.parse(rawBody) as WhatsAppMetaWebhookPayload;
    const event = extractQuickReplyEvent(body);

    if (!event) {
      return NextResponse.json({ success: true, ignored: true });
    }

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

    const periodKey = parseWeeklyAnalysisQuickReplyActionKey(event.actionKey)!.periodKey;
    const context = await getLatestWeeklyAnalysisContext({
      userId: user.id,
      periodKey,
    });

    const delivery = context?.notificationDeliveries[0];
    if (!context || !delivery) {
      throw new Error("Webhook quick reply could not find the weekly analysis context.");
    }

    const existingReceipt =
      await prismaNotificationInteractionReceiptRepository.findByUserPeriodAction(
        {
          userId: user.id,
          periodKey,
          actionKey: event.actionKey,
        }
      );

    if (existingReceipt?.status === "SENT") {
      return NextResponse.json({ success: true, ignored: true });
    }

    if (
      !existingReceipt ||
      existingReceipt.status === "FAILED" ||
      existingReceipt.status === "IGNORED"
    ) {
      await prismaNotificationInteractionReceiptRepository.upsertPendingReceipt({
        userId: user.id,
        notificationRunId: context.id,
        notificationDeliveryId: delivery.id,
        sourceMessageId: event.sourceMessageId,
        replyMessageId: event.replyMessageId,
        periodKey,
        actionKey: event.actionKey,
        meta: {
          source: "webhook",
          phoneE164: event.phoneE164,
          buttonLabel: event.buttonLabel,
          receivedAt: event.receivedAt,
        },
        receivedAt: event.receivedAt,
      });
    }

    await inngest.send({
      name: "notifications/whatsapp.interaction.received",
      data: event,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    Sentry.captureException(error, {
      tags: {
        feature: "notifications-weekly-digest",
        component: "control-plane",
        stage: "webhook",
      },
    });

    const message =
      error instanceof Error ? error.message : "Webhook processing failed";

    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status: /signature|verify/i.test(message) ? 401 : 500 }
    );
  }
}
