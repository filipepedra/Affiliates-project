import type { Prisma } from "@prisma/client";
import type { SyncStep } from "@/types/sync";

export type ConsentReplayMeta = {
  consentReplayRequested?: boolean;
  consentReplayRequestedAt?: string;
  consentReplayRequestedCount?: number;
  consentReplayRequestedSample?: string[];
};

export const SYNC_FAILURE_REASON_AUTHORISED_CONSENT_WITH_ZERO_RESOURCES =
  "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES" as const;

export type SyncFailureReason =
  typeof SYNC_FAILURE_REASON_AUTHORISED_CONSENT_WITH_ZERO_RESOURCES;

/**
 * Sync job metadata stored on the SyncJob record (JSON).
 * Values are written incrementally as steps progress.
 */
export type SyncJobMeta = Prisma.JsonObject &
  ConsentReplayMeta & {
    stepStatus?: Partial<Record<SyncStep, "success" | "failed">>;
    stepErrors?: Partial<Record<SyncStep, string>>;
    consentsSynced?: number;
    resourcesSynced?: number;
    resourcesAvailableAccounts?: number;
    resourcesAvailableCards?: number;
    resourcesUnavailable?: number;
    resourcesRefreshFailedCount?: number;
    resourcesReauthorizationRequiredCount?: number;
    accountsSynced?: number;
    accountsDetailsRefreshed?: number;
    accountsDetailsSkippedFresh?: number;
    accountsSource?: "api" | "db_fallback";
    accountsTotalForWork?: number;
    accountBalancesSynced?: number;
    accountBalancesFailed?: number;
    accountTransactionsSynced?: number;
    accountTransactionModeCounts?: Record<string, number>;
    creditCardsSynced?: number;
    creditCardsDetailsRefreshed?: number;
    creditCardsDetailsSkippedFresh?: number;
    creditCardsSource?: "api" | "db_fallback";
    creditCardsTotalForWork?: number;
    billsSynced?: number;
    billTransactionsReconciled?: number;
    billPlaceholdersReconciled?: number;
    creditCardLimitsSynced?: number;
    creditCardLimitsFailed?: number;
    creditCardTransactionsSynced?: number;
    creditCardTransactionModeCounts?: Record<string, number>;
    creditCardFallbackCounts?: Record<string, number>;
    categorizationTotal?: number;
    categorizationRetriesExhausted?: boolean;
    categorizationRetriesExhaustedAt?: string;
    syncRunId?: string;
    syncFailureReason?: SyncFailureReason;
    degradedAuthorisedZeroResourcesDetected?: boolean;
    degradedAuthorisedZeroResourcesDetectedAt?: string;
    degradedAuthorisedZeroResourcesConsentsCount?: number;
    degradedAuthorisedZeroResourcesResourcesAvailableAccounts?: number;
    degradedAuthorisedZeroResourcesResourcesAvailableCards?: number;
    degradedAuthorisedZeroResourcesAccountsTotalForWork?: number;
    degradedAuthorisedZeroResourcesCreditCardsTotalForWork?: number;
  };

export function normalizeSyncJobMeta(meta: unknown): Prisma.JsonObject {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) {
    return {};
  }
  return meta as Prisma.JsonObject;
}
