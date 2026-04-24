import { randomUUID } from "crypto";
import { subDays } from "date-fns";
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/utils";
import { prisma } from "@/lib/prisma";
import { getMergedMetaCloudConfigDiagnostics } from "@/lib/notifications/delivery/whatsapp/meta-webhook-config-diagnostics";
import { checkMetaWebhookSubscriptionReadiness } from "@/lib/notifications/delivery/whatsapp/meta-webhook-readiness";

export const dynamic = "force-dynamic";

function isProductionEnvironment(): boolean {
  return process.env.VERCEL_ENV === "production";
}

export async function GET() {
  const correlationId = randomUUID();
  const adminResult = await requireAdmin();
  if ("error" in adminResult) {
    return adminResult.error;
  }

  if (!isProductionEnvironment()) {
    return NextResponse.json(
      {
        success: false,
        error: "Disponivel apenas em producao.",
        correlationId,
      },
      { status: 403 }
    );
  }

  try {
    const configDiagnostics = getMergedMetaCloudConfigDiagnostics();
    const webhookSubscription = await checkMetaWebhookSubscriptionReadiness();
    const latestWebhookReceipt =
      await prisma.notificationInteractionReceipt.findFirst({
        where: {
          meta: {
            path: ["source"],
            equals: "webhook",
          },
          receivedAt: {
            gte: subDays(new Date(), 7),
          },
        },
        orderBy: {
          receivedAt: "desc",
        },
        select: {
          receivedAt: true,
          status: true,
        },
      });

    const secretsReady =
      configDiagnostics.missingKeys.length === 0 &&
      configDiagnostics.invalidKeys.length === 0;
    const ready = secretsReady && webhookSubscription.ready;

    return NextResponse.json({
      success: true,
      correlationId,
      ready,
      checks: {
        secrets: {
          ready: secretsReady,
          missingKeys: configDiagnostics.missingKeys,
          invalidKeys: configDiagnostics.invalidKeys,
          baseUrlFormat: configDiagnostics.baseUrlFormat,
          usesDefaultBaseUrl: configDiagnostics.usedDefaultBaseUrl,
        },
        webhookSubscription: {
          ready: webhookSubscription.ready,
          reasonCode: webhookSubscription.reasonCode,
          httpStatus: webhookSubscription.httpStatus ?? null,
          subscribedAppCount: webhookSubscription.subscribedAppCount ?? null,
          messagesSubscribedAppCount:
            webhookSubscription.messagesSubscribedAppCount ?? null,
          graphTraceId: webhookSubscription.graphTraceId ?? null,
        },
        lastWebhookReceipt: latestWebhookReceipt
          ? {
              receivedAt: latestWebhookReceipt.receivedAt.toISOString(),
              status: latestWebhookReceipt.status,
              ageHours: Math.max(
                0,
                Math.floor(
                  (Date.now() - latestWebhookReceipt.receivedAt.getTime()) /
                    (60 * 60 * 1000)
                )
              ),
            }
          : null,
      },
    });
  } catch (error) {
    console.error("weekly_analysis_webhook_readiness_failed", {
      correlationId,
      error:
        error instanceof Error
          ? {
              message: error.message,
              name: error.name,
            }
          : null,
    });

    Sentry.captureException(error, {
      tags: {
        feature: "notifications-weekly-digest",
        component: "control-plane",
        stage: "webhook_readiness_admin",
        failure_class: "runtime_error",
      },
      extra: {
        correlationId,
      },
    });

    return NextResponse.json(
      {
        success: false,
        error: "Falha ao consultar o readiness do webhook.",
        correlationId,
      },
      { status: 500 }
    );
  }
}
