import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import {
  defaultNotificationPayloadRenderer,
  generateInsightCandidates,
  type NotificationPayload,
  type NotificationPayloadContent,
} from "@/lib/notifications";
import { createMetaCloudDeliveryAdapter } from "@/lib/notifications/delivery/whatsapp";
import type {
  NotificationDeliverySenderPort,
  NotificationTextDeliverySenderPort,
} from "@/lib/notifications/ports";
import {
  buildWeeklyDigestInteractionToken as buildWeeklyDigestInteractionTokenBase,
  WEEKLY_DIGEST_INTERACTIVE_ACTION_KEY,
  verifyWhatsAppWeeklyDigestInteractionToken,
} from "@/lib/notifications/delivery/whatsapp/interaction-token";
import {
  buildWeeklySnapshot,
  getWeeklyPeriodFromWeekRef,
} from "@/lib/notifications/weekly-snapshot";

function buildReceiptKey(receipt: {
  userId: string;
  periodKey: string;
  actionKey: string;
}): string {
  return `${receipt.userId}:${receipt.periodKey}:${receipt.actionKey}`;
}

function isPrismaUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

export function buildWeeklyDigestInteractionToken(params: {
  userId: string;
  periodKey: string;
  actionKey: string;
  secret: string;
  now?: number;
}): string {
  return buildWeeklyDigestInteractionTokenBase(params);
}

function buildReplyBody(content: NotificationPayloadContent): string {
  const highlights = content.highlights
    .slice(0, 3)
    .map(highlight => `• ${highlight.text}`);
  return [
    `${content.title} ✨`,
    content.summary,
    highlights.length > 0 ? highlights.join("\n") : undefined,
    "Se quiser, eu resumo isso de novo na próxima semana 🙂",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export async function handleWeeklyDigestInteraction(params: {
  token: string;
  rawBodyHash: string;
  secret: string;
}) {
  const verified = verifyWhatsAppWeeklyDigestInteractionToken({
    token: params.token,
    secret: params.secret,
  });

  if (!verified.ok) {
    return { status: "ignored" as const, reason: verified.reason };
  }

  const { uid, pk, ak } = verified.payload;
  const receiptKey = buildReceiptKey({
    userId: uid,
    periodKey: pk,
    actionKey: ak,
  });
  const now = new Date();
  const user = await prisma.user.findUnique({
    where: { id: uid },
    select: { id: true, phone: true },
  });
  if (!user?.phone) {
    return { status: "ignored" as const, reason: "missing_destination" };
  }
  const receiptModel = prisma.notificationInteractionReceipt;
  const existing = await receiptModel.findUnique({
    where: {
      userId_periodKey_actionKey: {
        userId: uid,
        periodKey: pk,
        actionKey: ak,
      },
    },
  });
  if (existing) {
    return { status: "deduped" as const, message: "Já enviada." };
  }

  try {
    await receiptModel.create({
      data: {
        userId: uid,
        periodKey: pk,
        actionKey: ak,
        provider: "meta_cloud_api",
        providerRef: params.rawBodyHash,
        receivedAt: now,
      },
    });
  } catch (error) {
    if (isPrismaUniqueConstraintError(error)) {
      return { status: "deduped" as const, message: "Já enviada." };
    }

    throw error;
  }

  const period = getWeeklyPeriodFromWeekRef(pk);
  const snapshot = await buildWeeklySnapshot({ userId: uid, period });
  const candidates = await generateInsightCandidates({
    input: {
      userId: uid,
      trigger: "manual",
      dryRun: false,
      maxNotifications: 1,
      period,
      idempotency: {
        runId: `interactive:${receiptKey}`,
        idempotencyKey: `interactive:${receiptKey}`,
        periodKey: pk,
      },
    },
    snapshot,
  });
  const [selectedCandidate] = candidates;
  const payloads = await defaultNotificationPayloadRenderer.renderPayloads({
    input: {
      userId: uid,
      trigger: "manual",
      dryRun: false,
      maxNotifications: 1,
      period,
      idempotency: {
        runId: `interactive:${receiptKey}`,
        idempotencyKey: `interactive:${receiptKey}`,
        periodKey: pk,
      },
    },
    snapshot,
    selectedCandidates: selectedCandidate ? [selectedCandidate] : [],
  });
  const body = buildReplyBody(
    payloads[0]?.content ?? {
      title: "Seu resumo semanal",
      summary: "A análise foi processada.",
      highlights: [],
      locale: "pt-BR",
    }
  );
  const adapter: NotificationDeliverySenderPort &
    NotificationTextDeliverySenderPort = createMetaCloudDeliveryAdapter();
  await adapter.sendText({
    destination: user.phone,
    body,
  });

  return { status: "sent" as const, message: "Análise enviada." };
}
