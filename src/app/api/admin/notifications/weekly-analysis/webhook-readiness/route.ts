import { randomUUID } from "crypto";
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/utils";
import { prisma } from "@/lib/prisma";
import { getMetaCloudConfigSafeDiagnostics } from "@/lib/notifications/delivery/whatsapp/meta-cloud-config";
import { checkMetaWebhookSubscriptionReadiness } from "@/lib/notifications/delivery/whatsapp/meta-webhook-readiness";

export const dynamic = "force-dynamic";

function isProductionEnvironment(): boolean {
  return process.env.VERCEL_ENV === "production";
}

function getWebhookSecretDiagnostics() {
  const diagnostics: {
    missingKeys: string[];
    invalidKeys: string[];
  } = {
    missingKeys: [],
    invalidKeys: [],
  };

  const requiredKeys = [
    "WHATSAPP_META_WEBHOOK_VERIFY_TOKEN",
    "WHATSAPP_META_APP_SECRET",
  ] as const;

  for (const key of requiredKeys) {
    const rawValue = process.env[key];
    const trimmedValue = rawValue?.trim() ?? "";

    if (!trimmedValue) {
      diagnostics.missingKeys.push(key);
      continue;
    }

    if (rawValue !== trimmedValue || trimmedValue.length < 8) {
      diagnostics.invalidKeys.push(key);
    }
  }

  return diagnostics;
}

function mergeConfigDiagnostics(
  baseDiagnostics: ReturnType<typeof getMetaCloudConfigSafeDiagnostics>,
  extraDiagnostics: ReturnType<typeof getWebhookSecretDiagnostics>
) {
  return {
    missingKeys: [
      ...baseDiagnostics.missingKeys,
      ...extraDiagnostics.missingKeys.filter(
        key => !baseDiagnostics.missingKeys.includes(key)
      ),
    ],
    invalidKeys: [
      ...baseDiagnostics.invalidKeys,
      ...extraDiagnostics.invalidKeys.filter(
        key => !baseDiagnostics.invalidKeys.includes(key)
      ),
    ],
    usedDefaultBaseUrl: baseDiagnostics.usedDefaultBaseUrl,
    baseUrlFormat: baseDiagnostics.baseUrlFormat,
  };
}

export async function GET() {
  const correlationId = randomUUID();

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

  const adminResult = await requireAdmin();
  if ("error" in adminResult) {
    return adminResult.error;
  }

  try {
    const configDiagnostics = mergeConfigDiagnostics(
      getMetaCloudConfigSafeDiagnostics(),
      getWebhookSecretDiagnostics()
    );
    const webhookSubscription = await checkMetaWebhookSubscriptionReadiness();
    const latestWebhookReceipt =
      await prisma.notificationInteractionReceipt.findFirst({
        where: {
          meta: {
            path: ["source"],
            equals: "webhook",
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
