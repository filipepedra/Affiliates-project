import type { NotificationsEngineRunResult } from "@/lib/notifications";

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

function getPolicyAllowedValue(
  runtime: NotificationsEngineRunResult
): boolean | null {
  const policyAllowed = runtime.delivery?.meta?.policyAllowed;
  return typeof policyAllowed === "boolean" ? policyAllowed : null;
}

function dedupeReasonCodes(reasonCodes: string[]): string[] {
  return Array.from(new Set(reasonCodes.filter(Boolean)));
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

export function serializeManualWeeklyDigestTriggerResponse(
  params: SerializeManualWeeklyDigestTriggerParams
): ManualWeeklyDigestTriggerResponse {
  const policyAllowed = getPolicyAllowedValue(params.runtime);
  const reasonCodes = dedupeReasonCodes(params.runtime.skipReasonCodes);
  const outcome = params.runtime.outcome;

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
