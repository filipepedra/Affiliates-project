import type { NotificationsEngineRunResult } from "@/lib/notifications";
import {
  deriveWeeklyDigestMonitoringOutcome,
  type WeeklyDigestMonitoringOutcome,
} from "@/lib/notifications/monitoring/weekly-digest-monitoring-outcome";
import type {
  PersistedNotificationDelivery,
  PersistedNotificationRun,
} from "@/lib/notifications/ports";

export type ManualWeeklyDigestTriggerMode = "dry_run" | "live";

export type ManualWeeklyDigestTriggerResponse = {
  success: boolean;
  request: {
    userId: string;
    mode: ManualWeeklyDigestTriggerMode;
    canonicalPeriodKey: string;
    runtimePeriodKey: string;
    weekRef?: string;
  };
  operationalStatus: {
    allowed: boolean;
    blocked: boolean;
    skipped: boolean;
    queued: boolean;
    sent: boolean;
    failed: boolean;
  };
  runtimeOutcome: "skipped" | "queued" | "sent" | "failed";
  reasonCodes: string[];
  analysisSummary?: {
    code: "NO_WEEKLY_TRANSACTIONS" | "NO_MEANINGFUL_WEEKLY_SIGNAL";
    message: string;
  };
  run: {
    id: string;
    status: "PROCESSING" | "COMPLETED" | "FAILED";
    triggerSource: string;
    periodKey: string;
    startedAt: string | null;
    finishedAt: string | null;
  } | null;
  delivery: {
    id: string;
    status: "PENDING" | "QUEUED" | "SENT" | "FAILED" | "SKIPPED";
    channel: "WHATSAPP";
    attemptCount: number;
    providerMessageId: string | null;
  } | null;
  preview: {
    sanitized: true;
    candidateCount: number;
    selectedCandidateCount: number;
    payloadCount: number;
    locales: string[];
    notificationKind: "weekly_digest";
  };
};

export type ManualWeeklyDigestMonitoringResponse = {
  success: true;
  data: Array<{
    run: {
      id: string;
      userId: string;
      status: PersistedNotificationRun["status"];
      triggerSource: string;
      notificationType: string;
      periodKey: string;
      startedAt: string | null;
      finishedAt: string | null;
      createdAt: string;
      updatedAt: string;
      error: string | null;
    };
    deliveries: Array<{
      id: string;
      notificationRunId: string;
      userId: string;
      channel: PersistedNotificationDelivery["channel"];
      status: PersistedNotificationDelivery["status"];
      periodKey: string;
      attemptCount: number;
      providerMessageId: string | null;
      queuedAt: string | null;
      sentAt: string | null;
      failedAt: string | null;
      createdAt: string;
      updatedAt: string;
      error: string | null;
    }>;
    outcome: WeeklyDigestMonitoringOutcome;
  }>;
  count: number;
  pagination: {
    limit: number;
    offset: number;
  };
};

type SerializeManualWeeklyDigestTriggerParams = {
  request: {
    userId: string;
    mode: ManualWeeklyDigestTriggerMode;
    canonicalPeriodKey: string;
    runtimePeriodKey: string;
    weekRef?: string;
  };
  runtime: NotificationsEngineRunResult;
};

type SerializeManualWeeklyDigestMonitoringParams = {
  runs: Array<{
    run: PersistedNotificationRun;
    deliveries: PersistedNotificationDelivery[];
  }>;
  count: number;
  limit: number;
  offset: number;
};

function getPolicyAllowedValue(
  runtime: NotificationsEngineRunResult
): boolean | null {
  const policyAllowed = runtime.delivery?.meta?.policyAllowed;
  return typeof policyAllowed === "boolean" ? policyAllowed : null;
}

function dedupeReasonCodes(reasonCodes: string[]): string[] {
  return Array.from(new Set(reasonCodes.filter(Boolean)));
}

function buildAnalysisSummary(params: {
  runtimeOutcome: NotificationsEngineRunResult["outcome"];
  reasonCodes: string[];
}): ManualWeeklyDigestTriggerResponse["analysisSummary"] {
  if (params.runtimeOutcome !== "skipped") {
    return undefined;
  }

  if (params.reasonCodes.includes("no_weekly_transactions_in_period")) {
    return {
      code: "NO_WEEKLY_TRANSACTIONS",
      message:
        "Não identificamos movimentações de entrada ou saída nas suas contas no período selecionado.",
    };
  }

  if (params.reasonCodes.includes("no_meaningful_weekly_signal")) {
    return {
      code: "NO_MEANINGFUL_WEEKLY_SIGNAL",
      message:
        "Não identificamos sinais financeiros relevantes no período selecionado para gerar uma análise semanal útil.",
    };
  }

  return undefined;
}

function toPublicRunStatus(
  status: NotificationsEngineRunResult["run"]["status"]
): "PROCESSING" | "COMPLETED" | "FAILED" {
  switch (status) {
    case "PROCESSING":
    case "COMPLETED":
    case "FAILED":
      return status;
    case "PENDING":
    case "CANCELED":
      return "FAILED";
  }
}

function sanitizeMonitoringError(error: string | null): string | null {
  if (!error) {
    return null;
  }

  return error
    .replace(/\\[nrt]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

export function deriveManualWeeklyDigestMonitoringOutcome(params: {
  runStatus: PersistedNotificationRun["status"];
  deliveries: PersistedNotificationDelivery[];
}): WeeklyDigestMonitoringOutcome {
  return deriveWeeklyDigestMonitoringOutcome(params);
}

export function serializeManualWeeklyDigestTriggerResponse(
  params: SerializeManualWeeklyDigestTriggerParams
): ManualWeeklyDigestTriggerResponse {
  const policyAllowed = getPolicyAllowedValue(params.runtime);
  const reasonCodes = dedupeReasonCodes(params.runtime.skipReasonCodes);
  const outcome = params.runtime.outcome;
  const analysisSummary = buildAnalysisSummary({
    runtimeOutcome: outcome,
    reasonCodes,
  });

  return {
    success: true,
    request: params.request,
    operationalStatus: {
      allowed:
        policyAllowed === true || outcome === "queued" || outcome === "sent",
      blocked: policyAllowed === false,
      skipped: outcome === "skipped",
      queued: outcome === "queued",
      sent: outcome === "sent",
      failed: outcome === "failed",
    },
    runtimeOutcome: outcome,
    reasonCodes,
    ...(analysisSummary ? { analysisSummary } : {}),
    run: params.runtime.run
      ? {
          id: params.runtime.run.id,
          status: toPublicRunStatus(params.runtime.run.status),
          triggerSource: params.runtime.run.triggerSource,
          periodKey: params.runtime.run.periodKey,
          startedAt: params.runtime.run.startedAt,
          finishedAt: params.runtime.run.finishedAt,
        }
      : null,
    delivery: params.runtime.delivery
      ? {
          id: params.runtime.delivery.id,
          status: params.runtime.delivery.status,
          channel: params.runtime.delivery.channel,
          attemptCount: params.runtime.delivery.attemptCount,
          providerMessageId: params.runtime.delivery.providerMessageId,
        }
      : null,
    preview: {
      sanitized: true,
      candidateCount: params.runtime.candidates.length,
      selectedCandidateCount: params.runtime.selectedCandidates.length,
      payloadCount: params.runtime.payloads.length,
      locales: Array.from(
        new Set(
          params.runtime.payloads
            .map(payload => payload.content.locale)
            .filter(
              (locale): locale is string =>
                typeof locale === "string" && locale.length > 0
            )
        )
      ),
      notificationKind: "weekly_digest",
    },
  };
}

export function serializeManualWeeklyDigestMonitoringResponse(
  params: SerializeManualWeeklyDigestMonitoringParams
): ManualWeeklyDigestMonitoringResponse {
  return {
    success: true,
    data: params.runs.map(entry => ({
      run: {
        id: entry.run.id,
        userId: entry.run.userId,
        status: entry.run.status,
        triggerSource: entry.run.triggerSource,
        notificationType: entry.run.notificationType,
        periodKey: entry.run.periodKey,
        startedAt: entry.run.startedAt,
        finishedAt: entry.run.finishedAt,
        createdAt: entry.run.createdAt,
        updatedAt: entry.run.updatedAt,
        error: sanitizeMonitoringError(entry.run.error),
      },
      deliveries: entry.deliveries.map(delivery => ({
        id: delivery.id,
        notificationRunId: delivery.notificationRunId,
        userId: delivery.userId,
        channel: delivery.channel,
        status: delivery.status,
        periodKey: delivery.periodKey,
        attemptCount: delivery.attemptCount,
        providerMessageId: delivery.providerMessageId,
        queuedAt: delivery.queuedAt,
        sentAt: delivery.sentAt,
        failedAt: delivery.failedAt,
        createdAt: delivery.createdAt,
        updatedAt: delivery.updatedAt,
        error: sanitizeMonitoringError(delivery.error),
      })),
      outcome: deriveManualWeeklyDigestMonitoringOutcome({
        runStatus: entry.run.status,
        deliveries: entry.deliveries,
      }),
    })),
    count: params.count,
    pagination: {
      limit: params.limit,
      offset: params.offset,
    },
  };
}
