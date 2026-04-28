import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  buildWeeklyDigestSentryTags,
  getObservabilityErrorClass,
  hashNotificationRef,
  WEEKLY_DIGEST_COMPONENT,
  WEEKLY_DIGEST_STAGE,
  type WeeklyDigestStage,
} from "@/lib/notifications/observability";
import { NotificationDeliverySendError } from "@/lib/notifications";
import { runWeeklyAnalysisManualTestForUser } from "@/lib/notifications/control-plane/weekly-analysis-manual-trigger";
import { getMergedMetaCloudConfigDiagnostics } from "@/lib/notifications/delivery/whatsapp/meta-webhook-config-diagnostics";
import { checkMetaWebhookSubscriptionReadiness } from "@/lib/notifications/delivery/whatsapp/meta-webhook-readiness";
import {
  serializeManualWeeklyDigestTriggerResponse,
  type ManualWeeklyDigestTriggerResponse,
} from "@/lib/serializers/notification-manual-trigger";
import { isWeeklyAnalysisRateLimited } from "./rate-limit-state";

export const dynamic = "force-dynamic";
const knownWeeklyDigestStages = new Set(Object.values(WEEKLY_DIGEST_STAGE));

type WeeklyAnalysisTestSuccessResponse = {
  success: true;
  correlationId: string;
  data: {
    selection: {
      periodKey: string;
      hasMovement: boolean;
      startAt: string;
      endAt: string;
    };
    trigger: ManualWeeklyDigestTriggerResponse;
  };
};

type WeeklyAnalysisErrorCode =
  | "NOT_PRODUCTION"
  | "UNAUTHORIZED"
  | "USER_NOT_FOUND"
  | "RATE_LIMITED"
  | "MANUAL_TRIGGER_CONFIGURATION_MISSING"
  | "MANUAL_TRIGGER_WEBHOOK_NOT_READY"
  | "MANUAL_TRIGGER_TEMPLATE_REJECTED"
  | "MANUAL_TRIGGER_PROVIDER_ERROR"
  | "MANUAL_TRIGGER_CONFLICT"
  | "MANUAL_TRIGGER_FAILED";

type WeeklyAnalysisTestErrorResponse = {
  success: false;
  error: string;
  errorCode: WeeklyAnalysisErrorCode;
  correlationId: string;
};

function buildErrorResponse(params: {
  status: number;
  message: string;
  errorCode: WeeklyAnalysisErrorCode;
  correlationId: string;
}) {
  const payload: WeeklyAnalysisTestErrorResponse = {
    success: false,
    error: params.message,
    errorCode: params.errorCode,
    correlationId: params.correlationId,
  };

  return NextResponse.json(payload, {
    status: params.status,
  });
}

export async function POST() {
  const correlationId = randomUUID();
  let clerkUserId: string | null = null;
  let internalUserId: string | null = null;

  try {
    if (process.env.VERCEL_ENV !== "production") {
      return buildErrorResponse({
        status: 403,
        message: "Disponivel apenas em producao.",
        errorCode: "NOT_PRODUCTION",
        correlationId,
      });
    }

    const session = await auth();
    clerkUserId = session.userId;

    if (!clerkUserId) {
      return buildErrorResponse({
        status: 401,
        message: "Nao autorizado",
        errorCode: "UNAUTHORIZED",
        correlationId,
      });
    }

    const configDiagnostics = getMergedMetaCloudConfigDiagnostics();
    if (hasConfigValidationFailure(configDiagnostics)) {
      return buildConfigMissingErrorResponse({
        correlationId,
        internalUserId: null,
        clerkUserId,
        configDiagnostics,
      });
    }

    const user = await prisma.user.findUnique({
      where: {
        clerkId: clerkUserId,
      },
      select: {
        id: true,
      },
    });

    if (!user) {
      return buildErrorResponse({
        status: 404,
        message: "Usuario nao encontrado",
        errorCode: "USER_NOT_FOUND",
        correlationId,
      });
    }
    internalUserId = user.id;

    if (isWeeklyAnalysisRateLimited(user.id)) {
      return buildErrorResponse({
        status: 429,
        message:
          "Aguarde 1 minuto antes de tentar novamente a analise semanal.",
        errorCode: "RATE_LIMITED",
        correlationId,
      });
    }

    const webhookReadiness = await checkMetaWebhookSubscriptionReadiness();
    if (!webhookReadiness.ready) {
      // configuration_missing here means WHATSAPP_META_WABA_ID is absent/invalid —
      // the route config preflight (getMergedMetaCloudConfigDiagnostics) already
      // validates the full sending config and runs before this point, so any
      // configuration_missing from readiness is exclusively a WABA_ID gap.
      const isUnverifiable =
        (webhookReadiness.reasonCode === "graph_api_error" &&
          webhookReadiness.httpStatus === 403) ||
        webhookReadiness.reasonCode === "configuration_missing";

      if (isUnverifiable) {
        const userRef = hashNotificationRef(user.id);
        const clerkUserRef = hashNotificationRef(clerkUserId);
        console.warn("weekly_analysis_webhook_readiness_unverifiable", {
          correlationId,
          userRef,
          clerkUserRef,
          webhookReadinessReason: webhookReadiness.reasonCode,
          webhookHttpStatus: webhookReadiness.httpStatus,
          webhookGraphTraceId: webhookReadiness.graphTraceId,
          note: "Token may lack whatsapp_business_management permission; proceeding",
        });
        Sentry.captureMessage(
          "WhatsApp webhook readiness unverifiable — token may lack management scope",
          {
            level: "warning",
            tags: {
              ...buildWeeklyDigestSentryTags({
                component: WEEKLY_DIGEST_COMPONENT.manualTrigger,
                stage: "webhook_readiness_preflight",
                deliveryMode: "real",
              }),
              failure_class: "webhook_readiness_unverifiable",
            },
            extra: {
              correlationId,
              userRef,
              clerkUserRef,
              webhookReadinessReason: webhookReadiness.reasonCode,
              webhookHttpStatus: webhookReadiness.httpStatus,
              webhookGraphTraceId: webhookReadiness.graphTraceId,
            },
          }
        );
      } else {
        return buildWebhookNotReadyErrorResponse({
          correlationId,
          internalUserId: user.id,
          clerkUserId,
          readiness: webhookReadiness,
        });
      }
    }

    const { runtime, selection, runtimePeriodKey } =
      await runWeeklyAnalysisManualTestForUser({
        userId: user.id,
      });

    const trigger = serializeManualWeeklyDigestTriggerResponse({
      request: {
        userId: user.id,
        mode: "live",
        canonicalPeriodKey: selection.periodKey,
        runtimePeriodKey,
        weekRef: selection.period.weekRef,
      },
      runtime,
    });

    const responseBody: WeeklyAnalysisTestSuccessResponse = {
      success: true,
      correlationId,
      data: {
        selection: {
          periodKey: selection.periodKey,
          hasMovement: selection.hasMovement,
          startAt: selection.period.startAt,
          endAt: selection.period.endAt,
        },
        trigger,
      },
    };

    return NextResponse.json(responseBody);
  } catch (error) {
    const stage = getRuntimeStage(error);
    const classifiedError = classifyManualTriggerError(error);
    const configDiagnostics =
      classifiedError.errorCode === "MANUAL_TRIGGER_CONFIGURATION_MISSING"
        ? getMergedMetaCloudConfigDiagnostics()
        : null;
    const userRef = internalUserId ? hashNotificationRef(internalUserId) : null;
    const clerkUserRef = clerkUserId ? hashNotificationRef(clerkUserId) : null;

    console.error("weekly_analysis_manual_test_failed", {
      correlationId,
      userRef,
      clerkUserRef,
      runtimeStage: stage,
      failureClass: classifiedError.failureClass,
      errorCode: classifiedError.errorCode,
      providerReasonCode: classifiedError.providerReasonCode,
      providerHttpStatus: classifiedError.providerHttpStatus,
      providerCode: classifiedError.providerCode,
      providerTraceId: classifiedError.providerTraceId,
      configMissingKeys: configDiagnostics?.missingKeys,
      configInvalidKeys: configDiagnostics?.invalidKeys,
      configBaseUrlFormat: configDiagnostics?.baseUrlFormat,
      configUsesDefaultBaseUrl: configDiagnostics?.usedDefaultBaseUrl,
      errorClass: getObservabilityErrorClass(error),
    });

    Sentry.captureException(error, {
      tags: {
        ...buildWeeklyDigestSentryTags({
          component: WEEKLY_DIGEST_COMPONENT.manualTrigger,
          stage,
          deliveryMode: "real",
        }),
        failure_class: classifiedError.failureClass,
      },
      extra: {
        clerkUserRef,
        userRef,
        correlationId,
        runtimeStage: stage,
        errorCode: classifiedError.errorCode,
        providerReasonCode: classifiedError.providerReasonCode,
        providerHttpStatus: classifiedError.providerHttpStatus,
        providerCode: classifiedError.providerCode,
        providerTraceId: classifiedError.providerTraceId,
        configMissingKeyCount: configDiagnostics?.missingKeys.length,
        configInvalidKeyCount: configDiagnostics?.invalidKeys.length,
        configBaseUrlFormat: configDiagnostics?.baseUrlFormat,
        configUsesDefaultBaseUrl: configDiagnostics?.usedDefaultBaseUrl,
      },
    });

    return buildErrorResponse({
      status: classifiedError.status,
      message: classifiedError.message,
      errorCode: classifiedError.errorCode,
      correlationId,
    });
  }
}

function hasConfigValidationFailure(configDiagnostics: {
  missingKeys: string[];
  invalidKeys: string[];
}): boolean {
  return (
    configDiagnostics.missingKeys.length > 0 ||
    configDiagnostics.invalidKeys.length > 0
  );
}

function buildConfigMissingErrorResponse(params: {
  correlationId: string;
  internalUserId: string | null;
  clerkUserId: string;
  configDiagnostics: ReturnType<typeof getMergedMetaCloudConfigDiagnostics>;
}) {
  const userRef = params.internalUserId
    ? hashNotificationRef(params.internalUserId)
    : null;
  const clerkUserRef = hashNotificationRef(params.clerkUserId);

  console.error("weekly_analysis_manual_trigger_config_preflight_failed", {
    correlationId: params.correlationId,
    userRef,
    clerkUserRef,
    runtimeStage: "config_preflight",
    failureClass: "config_error",
    errorCode: "MANUAL_TRIGGER_CONFIGURATION_MISSING",
    configMissingKeys: params.configDiagnostics.missingKeys,
    configInvalidKeys: params.configDiagnostics.invalidKeys,
    configBaseUrlFormat: params.configDiagnostics.baseUrlFormat,
    configUsesDefaultBaseUrl: params.configDiagnostics.usedDefaultBaseUrl,
  });

  const sentryError = new Error(
    "WhatsApp manual trigger config preflight failed"
  );
  Sentry.captureException(sentryError, {
    tags: {
      ...buildWeeklyDigestSentryTags({
        component: WEEKLY_DIGEST_COMPONENT.manualTrigger,
        stage: "config_preflight",
        deliveryMode: "real",
      }),
      failure_class: "config_error",
    },
    extra: {
      correlationId: params.correlationId,
      userRef,
      clerkUserRef,
      errorCode: "MANUAL_TRIGGER_CONFIGURATION_MISSING",
      configMissingKeyCount: params.configDiagnostics.missingKeys.length,
      configInvalidKeyCount: params.configDiagnostics.invalidKeys.length,
      configBaseUrlFormat: params.configDiagnostics.baseUrlFormat,
      configUsesDefaultBaseUrl: params.configDiagnostics.usedDefaultBaseUrl,
    },
  });

  return buildErrorResponse({
    status: 503,
    message:
      "Configuração do WhatsApp incompleta. Revise as variáveis obrigatórias e tente novamente.",
    errorCode: "MANUAL_TRIGGER_CONFIGURATION_MISSING",
    correlationId: params.correlationId,
  });
}

function buildWebhookNotReadyErrorResponse(params: {
  correlationId: string;
  internalUserId: string | null;
  clerkUserId: string;
  readiness: Awaited<ReturnType<typeof checkMetaWebhookSubscriptionReadiness>>;
}) {
  const userRef = params.internalUserId
    ? hashNotificationRef(params.internalUserId)
    : null;
  const clerkUserRef = hashNotificationRef(params.clerkUserId);

  console.error("weekly_analysis_manual_trigger_webhook_not_ready", {
    correlationId: params.correlationId,
    userRef,
    clerkUserRef,
    runtimeStage: "webhook_readiness_preflight",
    failureClass: "webhook_not_ready",
    errorCode: "MANUAL_TRIGGER_WEBHOOK_NOT_READY",
    webhookReadinessReason: params.readiness.reasonCode,
    webhookHttpStatus: params.readiness.httpStatus,
    webhookSubscribedAppCount: params.readiness.subscribedAppCount,
    webhookMessagesSubscribedAppCount:
      params.readiness.messagesSubscribedAppCount,
    webhookGraphTraceId: params.readiness.graphTraceId,
  });

  const sentryError = new Error(
    "WhatsApp webhook readiness preflight failed for manual trigger"
  );
  Sentry.captureException(sentryError, {
    tags: {
      ...buildWeeklyDigestSentryTags({
        component: WEEKLY_DIGEST_COMPONENT.manualTrigger,
        stage: "webhook_readiness_preflight",
        deliveryMode: "real",
      }),
      failure_class: "webhook_not_ready",
    },
    extra: {
      correlationId: params.correlationId,
      userRef,
      clerkUserRef,
      errorCode: "MANUAL_TRIGGER_WEBHOOK_NOT_READY",
      webhookReadinessReason: params.readiness.reasonCode,
      webhookHttpStatus: params.readiness.httpStatus,
      webhookSubscribedAppCount: params.readiness.subscribedAppCount,
      webhookMessagesSubscribedAppCount:
        params.readiness.messagesSubscribedAppCount,
      webhookGraphTraceId: params.readiness.graphTraceId,
    },
  });

  return buildErrorResponse({
    status: 503,
    message: `Webhook do WhatsApp não está pronto para receber mensagens. Valide a assinatura no Meta e tente novamente. Ref: ${params.correlationId}`,
    errorCode: "MANUAL_TRIGGER_WEBHOOK_NOT_READY",
    correlationId: params.correlationId,
  });
}

function getRuntimeStage(error: unknown): string {
  const stage = extractRuntimeStage(error);

  if (stage) {
    return stage;
  }

  return WEEKLY_DIGEST_STAGE.manualTrigger;
}

function extractRuntimeStage(error: unknown): WeeklyDigestStage | null {
  if (
    typeof error === "object" &&
    error !== null &&
    "stage" in error &&
    typeof error.stage === "string" &&
    isKnownWeeklyDigestStage(error.stage)
  ) {
    return error.stage;
  }

  return null;
}

function isKnownWeeklyDigestStage(stage: string): stage is WeeklyDigestStage {
  return knownWeeklyDigestStages.has(stage as WeeklyDigestStage);
}

function isKnownRequestConflict(error: unknown): boolean {
  // This route currently performs no other Prisma writes, so P2002 maps to the idempotency conflict.
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

type ClassifiedManualTriggerError = {
  status: number;
  errorCode: WeeklyAnalysisErrorCode;
  message: string;
  failureClass: string;
  providerReasonCode?: string;
  providerHttpStatus?: number;
  providerCode?: string;
  providerTraceId?: string;
};

function classifyManualTriggerError(
  error: unknown
): ClassifiedManualTriggerError {
  if (error instanceof NotificationDeliverySendError) {
    const normalized = error.normalizedError;

    if (normalized.reasonCode === "configuration_missing") {
      return {
        status: 503,
        errorCode: "MANUAL_TRIGGER_CONFIGURATION_MISSING",
        message:
          "Configuração do WhatsApp incompleta. Revise as variáveis obrigatórias e tente novamente.",
        failureClass: "config_error",
        providerReasonCode: normalized.reasonCode,
        providerHttpStatus: normalized.httpStatus,
        providerCode: normalized.providerCode,
        providerTraceId: normalized.providerTraceId,
      };
    }

    if (normalized.reasonCode === "template_request_rejected") {
      const providerCode = normalized.providerCode ?? "desconhecido";
      return {
        status: 502,
        errorCode: "MANUAL_TRIGGER_TEMPLATE_REJECTED",
        message: `Template WhatsApp rejeitado pelo provedor (código ${providerCode}). Revise a configuração no Meta e tente novamente.`,
        failureClass: normalized.failureClass,
        providerReasonCode: normalized.reasonCode,
        providerHttpStatus: normalized.httpStatus,
        providerCode: normalized.providerCode,
        providerTraceId: normalized.providerTraceId,
      };
    }

    return {
      status: 502,
      errorCode: "MANUAL_TRIGGER_PROVIDER_ERROR",
      message: "Falha do provedor ao enviar a analise semanal.",
      failureClass: normalized.failureClass,
      providerReasonCode: normalized.reasonCode,
      providerHttpStatus: normalized.httpStatus,
      providerCode: normalized.providerCode,
      providerTraceId: normalized.providerTraceId,
    };
  }

  if (isKnownRequestConflict(error)) {
    return {
      status: 409,
      errorCode: "MANUAL_TRIGGER_CONFLICT",
      message: "Conflito ao registrar o disparo manual. Tente novamente.",
      failureClass: "conflict",
    };
  }

  return {
    status: 500,
    errorCode: "MANUAL_TRIGGER_FAILED",
    message: "Falha ao disparar a analise semanal.",
    failureClass: "runtime_error",
  };
}
