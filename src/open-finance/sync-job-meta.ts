import type { Prisma } from "@prisma/client";
import type { SyncStep } from "@/types/sync";

export type ConsentReplayMeta = {
  consentReplayRequested?: boolean;
  consentReplayRequestedAt?: string;
  consentReplayRequestedCount?: number;
  consentReplayRequestedSample?: string[];
};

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
    resourcesRefreshFailedConsentIdsSample?: string[];
    accountsSynced?: number;
    accountsDetailsRefreshed?: number;
    accountsDetailsSkippedFresh?: number;
    accountsSource?: "api" | "db_fallback";
    accountsTotalForWork?: number;
    accountBalancesSynced?: number;
    accountBalancesFailed?: number;
    accountTransactionsSynced?: number;
    accountTransactionModes?: Record<
      string,
      "incremental" | "full" | "fallback_full"
    >;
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
    creditCardTransactionModes?: Record<string, string>;
    creditCardFallbacks?: Record<string, string>;
    categorizationTotal?: number;
    categorizationRetriesExhausted?: boolean;
    categorizationRetriesExhaustedAt?: string;
    syncRunId?: string;
  };

export function normalizeSyncJobMeta(meta: unknown): Prisma.JsonObject {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) {
    return {};
  }
  return meta as Prisma.JsonObject;
}
