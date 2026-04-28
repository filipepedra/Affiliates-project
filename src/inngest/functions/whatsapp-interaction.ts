import * as Sentry from "@sentry/nextjs";
import { hashNotificationRef } from "@/lib/notifications/observability";
import {
  getWeeklyPeriodFromWeekRef,
  buildWeeklySnapshot,
} from "@/lib/notifications/weekly-snapshot";
import { normalizePhone } from "@/lib/notifications/phone-resolver";
import { prisma } from "@/lib/prisma";
import { inngest } from "../client";
import {
  buildWeeklyAnalysisFollowupText,
  buildWeeklyAnalysisPayloadsForPeriod,
  mapWeeklyAnalysisFallbackFailureClass,
  countWeeklyTransactions,
  parseWeeklyAnalysisQuickReplyActionKey,
} from "@/lib/notifications/control-plane/weekly-analysis-flow";
import { prismaNotificationInteractionReceiptRepository } from "@/lib/notifications/adapters/prisma/notification-interaction-receipt-repository";
import { sendMetaCloudTextMessage } from "@/lib/notifications/delivery/whatsapp/meta-cloud-text-sender";

type WhatsAppWeeklyInteractionEventData = {
  sourceMessageId: string;
  replyMessageId?: string | null;
  contextMessageId?: string | null;
  phoneE164?: string | null;
  actionKey: string;
  extractedMessageType?: "interactive" | "button";
  canonicalPeriodKey?: string;
  runtimePeriodKey?: string | null;
  correlationId?: string;
  receiptId?: string | null;
  notificationRunId?: string | null;
  notificationDeliveryId?: string | null;
  ingestMode?: "webhook_meta" | "replay_local";
  buttonLabel?: string | null;
  receivedAt: string;
};

const receiptRepository = prismaNotificationInteractionReceiptRepository;

function normalizeRecipientPhone(rawPhone: string): string | null {
  const candidate = rawPhone.trim().startsWith("+")
    ? rawPhone.trim()
    : `+${rawPhone.trim()}`;
  const normalized = normalizePhone(candidate);
  return normalized.status === "normalized" ? normalized.phoneE164 : null;
}

function buildInteractionLogContext(params: {
  stage: string;
  userRef?: string | null;
  periodKey?: string | null;
  actionKey?: string | null;
  sourceMessageId?: string | null;
  receiptId?: string | null;
  providerMessageId?: string | null;
  status?: string | null;
  failureClass?: string | null;
  error?: string | null;
}) {
  return {
    feature: "notifications-weekly-digest",
    component: "control-plane",
    ...params,
  };
}

class WeeklyAnalysisFollowupError extends Error {
  readonly failureClass: string;

  constructor(message: string, failureClass: string) {
    super(message);
    this.name = "WeeklyAnalysisFollowupError";
    this.failureClass = failureClass;
  }
}

function normalizeFollowupFailureClass(error: unknown): string {
  if (error instanceof WeeklyAnalysisFollowupError) {
    return error.failureClass;
  }

  const message =
    error instanceof Error ? error.message.toLowerCase() : String(error);

  if (/payload/.test(message) && /empty/.test(message)) {
    return "empty_followup_payload";
  }

  if (/normalize/.test(message) && /phone/.test(message)) {
    return "phone_normalization_failed";
  }

  return "followup_processing_failed";
}

export const whatsappWeeklyAnalysisInteraction = inngest.createFunction(
  {
    id: "whatsapp-weekly-analysis-interaction",
    name: "WhatsApp Weekly Analysis Interaction",
    retries: 3,
    concurrency: {
      limit: 1,
      key: "event.data.sourceMessageId",
    },
  },
  { event: "notifications/whatsapp.interaction.received" },
  async ({ event, step }) => {
    const data = event.data as WhatsAppWeeklyInteractionEventData;
    const parsedAction = parseWeeklyAnalysisQuickReplyActionKey(data.actionKey);
    if (!parsedAction) {
      return { status: "ignored" as const, reason: "unsupported_action" };
    }

    const period = getWeeklyPeriodFromWeekRef(parsedAction.periodKey);
    const receipt = await step.run("resolve-receipt", async () => {
      if (data.receiptId) {
        const preResolved =
          await prisma.notificationInteractionReceipt.findUnique({
            where: {
              id: data.receiptId,
            },
            select: {
              id: true,
              userId: true,
              notificationRunId: true,
              notificationDeliveryId: true,
              sourceMessageId: true,
              replyMessageId: true,
              periodKey: true,
              actionKey: true,
              status: true,
              error: true,
              meta: true,
              receivedAt: true,
              processedAt: true,
              sentAt: true,
              failedAt: true,
              createdAt: true,
              updatedAt: true,
            },
          });

        if (!preResolved) {
          throw new Error(
            "Could not find receipt referenced by webhook event."
          );
        }

        return {
          ...preResolved,
          receivedAt: preResolved.receivedAt.toISOString(),
          processedAt: preResolved.processedAt?.toISOString() ?? null,
          sentAt: preResolved.sentAt?.toISOString() ?? null,
          failedAt: preResolved.failedAt?.toISOString() ?? null,
          createdAt: preResolved.createdAt.toISOString(),
          updatedAt: preResolved.updatedAt.toISOString(),
        };
      }

      const normalizedPhone = normalizeRecipientPhone(data.phoneE164 ?? "");
      if (!normalizedPhone) {
        throw new Error("Incoming WhatsApp phone could not be normalized.");
      }

      const user = await prisma.user.findUnique({
        where: {
          phone: normalizedPhone,
        },
        select: {
          id: true,
        },
      });

      if (!user) {
        throw new Error("Could not resolve the WhatsApp recipient user.");
      }

      const existing = await receiptRepository.findByUserPeriodAction({
        userId: user.id,
        periodKey: parsedAction.periodKey,
        actionKey: data.actionKey,
      });

      if (existing) {
        if (existing.status === "SENT") {
          return existing;
        }

        if (existing.status === "PENDING") {
          return existing;
        }

        if (existing.status === "PROCESSING") {
          return existing;
        }

        if (existing.status === "FAILED" || existing.status === "IGNORED") {
          return receiptRepository.upsertPendingReceipt({
            userId: user.id,
            notificationRunId: existing.notificationRunId,
            notificationDeliveryId: existing.notificationDeliveryId,
            sourceMessageId: data.sourceMessageId,
            replyMessageId: data.replyMessageId ?? null,
            periodKey: parsedAction.periodKey,
            actionKey: data.actionKey,
            meta: {
              source: "webhook",
              buttonLabel: data.buttonLabel ?? null,
              receivedAt: data.receivedAt,
            },
            receivedAt: data.receivedAt,
          });
        }
      }

      const notificationRun = await prisma.notificationRun.findFirst({
        where: {
          userId: user.id,
          notificationType: "weekly_digest",
          periodKey: parsedAction.periodKey,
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

      const notificationDelivery = notificationRun?.notificationDeliveries[0];
      if (!notificationRun || !notificationDelivery) {
        throw new Error("Could not find the weekly analysis run context.");
      }

      return receiptRepository.createPendingReceipt({
        userId: user.id,
        notificationRunId: notificationRun.id,
        notificationDeliveryId: notificationDelivery.id,
        sourceMessageId: data.sourceMessageId,
        replyMessageId: data.replyMessageId ?? null,
        periodKey: parsedAction.periodKey,
        actionKey: data.actionKey,
        meta: {
          source: "webhook",
          buttonLabel: data.buttonLabel ?? null,
          receivedAt: data.receivedAt,
        },
        receivedAt: data.receivedAt,
      });
    });

    const user = await step.run("resolve-user", async () => {
      const resolvedUser = await prisma.user.findUnique({
        where: {
          id: receipt.userId,
        },
        select: {
          id: true,
          phone: true,
        },
      });

      if (!resolvedUser) {
        throw new Error("Could not resolve the WhatsApp recipient user.");
      }

      return resolvedUser;
    });

    const fallbackPhoneFromMeta =
      receipt.meta && typeof receipt.meta === "object"
        ? (receipt.meta as Record<string, unknown>).phoneE164
        : null;
    const notificationDelivery = await step.run("resolve-delivery", async () =>
      prisma.notificationDelivery.findUnique({
        where: {
          id: receipt.notificationDeliveryId,
        },
        select: {
          destination: true,
        },
      })
    );
    const normalizedPhone =
      normalizeRecipientPhone(data.phoneE164 ?? "") ||
      normalizeRecipientPhone(
        typeof fallbackPhoneFromMeta === "string" ? fallbackPhoneFromMeta : ""
      ) ||
      normalizeRecipientPhone(notificationDelivery?.destination ?? "") ||
      normalizeRecipientPhone(user.phone ?? "");

    if (!normalizedPhone) {
      throw new Error("Incoming WhatsApp phone could not be normalized.");
    }

    if (receipt.status === "SENT") {
      return {
        status: "ignored" as const,
        reason: "already_sent",
        receiptId: receipt.id,
      };
    }

    const claimed = await step.run("claim-receipt", async () =>
      receiptRepository.claimPendingReceipt({
        id: receipt.id,
        meta: {
          sourceMessageId: data.sourceMessageId,
          buttonLabel: data.buttonLabel ?? null,
        },
        processedAt: new Date().toISOString(),
      })
    );

    if (!claimed) {
      return {
        status: "ignored" as const,
        reason: "already_processing",
        receiptId: receipt.id,
      };
    }

    try {
      const preGenText = await step.run(
        "resolve-pregened-followup",
        async () => {
          if (!receipt.notificationRunId) return null;
          const run = await prisma.notificationRun.findUnique({
            where: { id: receipt.notificationRunId },
            select: { meta: true },
          });
          const rawMeta = run?.meta;
          if (
            rawMeta &&
            typeof rawMeta === "object" &&
            !Array.isArray(rawMeta)
          ) {
            const text = (rawMeta as Record<string, unknown>)
              .preGeneratedFollowupText;
            return typeof text === "string" && text.length > 0 ? text : null;
          }
          return null;
        }
      );

      let messageBody: string;
      let logGenerationMode: string;
      let logHighlightCount = 0;

      if (preGenText) {
        messageBody = preGenText;
        logGenerationMode = "cached";
      } else {
        const hasMovement = await step.run(
          "count-period-transactions",
          async () =>
            countWeeklyTransactions({
              prisma,
              userId: user.id,
              period,
            })
        );

        const composition = await step.run(
          "build-followup-payloads",
          async () =>
            buildWeeklyAnalysisPayloadsForPeriod({
              input: {
                userId: user.id,
                trigger: "manual",
                dryRun: false,
                maxNotifications: 1,
                period,
                idempotency: {
                  runId: `interaction:${data.sourceMessageId}`,
                  idempotencyKey: `notif:${user.id}:weekly_digest:${parsedAction.periodKey}:interaction`,
                  periodKey: parsedAction.periodKey,
                },
              },
              snapshot: await buildWeeklySnapshot({
                userId: user.id,
                period,
              }),
              hasMovement: hasMovement > 0,
              actionKey: data.actionKey,
            })
        );

        const payload = composition.payloads[0];
        if (!payload) {
          throw new WeeklyAnalysisFollowupError(
            "Weekly analysis follow-up payload was empty.",
            "empty_followup_payload"
          );
        }

        const fallbackReason = composition.fallbackReason;
        if (composition.generationMode === "fallback" && fallbackReason) {
          const userRef = hashNotificationRef(user.id);
          const receiptRef = hashNotificationRef(claimed.id);
          await step.run("record-ai-fallback-warning", async () => {
            Sentry.captureMessage(
              "Weekly analysis follow-up AI generation failed",
              {
                level: "warning",
                tags: {
                  feature: "notifications-weekly-digest",
                  component: "control-plane",
                  stage: "webhook_followup_ai_generation",
                  failure_class:
                    mapWeeklyAnalysisFallbackFailureClass(fallbackReason),
                },
                extra: {
                  userRef,
                  periodKey: parsedAction.periodKey,
                  receiptRef,
                  fallbackReason,
                },
              }
            );
          });
        }

        messageBody = buildWeeklyAnalysisFollowupText(payload);
        logGenerationMode = composition.generationMode;
        logHighlightCount = payload.content.highlights.length;
      }

      const userRef = hashNotificationRef(user.id);
      const periodRef = hashNotificationRef(parsedAction.periodKey);
      const receiptRef = hashNotificationRef(claimed.id);
      const sourceMessageRef = hashNotificationRef(data.sourceMessageId);

      console.info("weekly_analysis_followup_composition_outcome", {
        feature: "notifications-weekly-digest",
        component: "control-plane",
        stage: "webhook_followup_ai_generation",
        generationMode: logGenerationMode,
        charCount: messageBody.length,
        highlightCount: logHighlightCount,
        userRef,
        periodRef,
        receiptRef,
        sourceMessageRef,
      });

      const sendResult = await step.run("send-followup-message", async () =>
        sendMetaCloudTextMessage({
          destination: normalizedPhone,
          body: messageBody,
          replyMessageId: data.replyMessageId ?? data.sourceMessageId,
        })
      );

      const updatedReceipt = await step.run("mark-receipt-sent", async () =>
        receiptRepository.markSent({
          id: claimed.id,
          replyMessageId: data.replyMessageId ?? data.sourceMessageId,
          meta: {
            providerMessageId: sendResult.providerMessageId,
            sourceMessageId: data.sourceMessageId,
            buttonLabel: data.buttonLabel ?? null,
          },
          sentAt: new Date().toISOString(),
        })
      );

      console.info(
        "weekly_analysis_interaction_followup_sent",
        buildInteractionLogContext({
          stage: "webhook_followup",
          userRef,
          periodKey: parsedAction.periodKey,
          actionKey: data.actionKey,
          sourceMessageId: data.sourceMessageId,
          receiptId: updatedReceipt.id,
          providerMessageId: sendResult.providerMessageId,
          status: updatedReceipt.status,
          error: null,
        })
      );

      return {
        status: "sent" as const,
        receiptId: updatedReceipt.id,
        providerMessageId: sendResult.providerMessageId,
      };
    } catch (error) {
      const failureClass = normalizeFollowupFailureClass(error);

      await step.run("mark-receipt-failed", async () =>
        receiptRepository.markFailed({
          id: claimed.id,
          status: "FAILED",
          error: error instanceof Error ? error.message : "Unknown failure",
          meta: {
            sourceMessageId: data.sourceMessageId,
            buttonLabel: data.buttonLabel ?? null,
            failure_class: failureClass,
          },
          failedAt: new Date().toISOString(),
        })
      );

      Sentry.captureException(error, {
        tags: {
          feature: "notifications-weekly-digest",
          component: "control-plane",
          stage: "webhook_followup",
          failure_class: failureClass,
        },
        extra: {
          correlationId: data.correlationId ?? null,
          userRef: hashNotificationRef(user.id),
          periodKey: parsedAction.periodKey,
          actionKey: data.actionKey,
          receiptId: claimed.id,
          sourceMessageId: data.sourceMessageId,
        },
      });

      console.error(
        "weekly_analysis_interaction_followup_failed",
        buildInteractionLogContext({
          stage: "webhook_followup",
          userRef: hashNotificationRef(user.id),
          periodKey: parsedAction.periodKey,
          actionKey: data.actionKey,
          sourceMessageId: data.sourceMessageId,
          receiptId: claimed.id,
          failureClass,
          status: "FAILED",
          error: error instanceof Error ? error.message : "Unknown failure",
        })
      );

      throw error;
    }
  }
);
