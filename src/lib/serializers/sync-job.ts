import { SyncJobStatus } from "@prisma/client";
import {
  normalizeSyncJobMeta,
  SYNC_FAILURE_REASON_AUTHORISED_CONSENT_WITH_ZERO_RESOURCES,
} from "@/open-finance/sync-job-meta";

const SAFE_META_FIELDS = new Set([
  "stepStatus",
  "consentsSynced",
  "resourcesSynced",
  "resourcesAvailableAccounts",
  "resourcesAvailableCards",
  "resourcesUnavailable",
  "resourcesRefreshFailedCount",
  "resourcesReauthorizationRequiredCount",
  "accountsSynced",
  "accountsDetailsRefreshed",
  "accountsDetailsSkippedFresh",
  "accountsSource",
  "accountsTotalForWork",
  "accountBalancesSynced",
  "accountBalancesFailed",
  "accountTransactionsSynced",
  "creditCardsSynced",
  "creditCardsDetailsRefreshed",
  "creditCardsDetailsSkippedFresh",
  "creditCardsSource",
  "creditCardsTotalForWork",
  "billsSynced",
  "creditCardLimitsSynced",
  "creditCardLimitsFailed",
  "creditCardTransactionsSynced",
  "categorizationTotal",
  "categorizationRetriesExhausted",
  "categorizationFailureReason",
  "categorizationFailedAt",
  "categorizationRemainingAfterRetries",
  "syncFailureReason",
  "degradedAuthorisedZeroResourcesDetectedAt",
  "degradedAuthorisedZeroResourcesConsentsCount",
  "degradedAuthorisedZeroResourcesResourcesAvailableAccounts",
  "degradedAuthorisedZeroResourcesResourcesAvailableCards",
  "degradedAuthorisedZeroResourcesAccountsTotalForWork",
  "degradedAuthorisedZeroResourcesCreditCardsTotalForWork",
]);

const GENERIC_SYNC_ERROR_MESSAGE = "Não foi possível concluir a sincronização.";
const REAUTHORIZATION_REQUIRED_ERROR_MESSAGE =
  "Sua conexão expirou. Reconecte a instituição para continuar a sincronização.";
const AUTHORISED_CONSENT_WITH_ZERO_RESOURCES_ERROR_MESSAGE =
  "Não encontramos contas ou cartões disponíveis nos consentimentos autorizados. Reconecte sua instituição e tente sincronizar novamente.";
const CANCELED_SYNC_ERROR_MESSAGE = "A sincronização foi cancelada.";

type SanitizeSyncJobClientStateInput = {
  status: SyncJobStatus;
  message: string | null;
  meta: unknown;
};

function readReauthorizationRequiredCount(meta: unknown) {
  const normalizedMeta = normalizeSyncJobMeta(meta);
  const value = normalizedMeta.resourcesReauthorizationRequiredCount;
  return typeof value === "number" && value > 0 ? value : 0;
}

function hasAuthorisedConsentWithZeroResourcesReason(meta: unknown) {
  const normalizedMeta = normalizeSyncJobMeta(meta);
  return (
    normalizedMeta.syncFailureReason ===
    SYNC_FAILURE_REASON_AUTHORISED_CONSENT_WITH_ZERO_RESOURCES
  );
}

export function sanitizeSyncJobMeta(meta: unknown) {
  const normalizedMeta = normalizeSyncJobMeta(meta);
  const safeMeta: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(normalizedMeta)) {
    if (SAFE_META_FIELDS.has(key)) {
      safeMeta[key] = value;
    }
  }

  return Object.keys(safeMeta).length > 0 ? safeMeta : null;
}

export function sanitizeSyncJobClientState({
  status,
  message,
  meta,
}: SanitizeSyncJobClientStateInput) {
  if (status === SyncJobStatus.ERROR) {
    const error =
      readReauthorizationRequiredCount(meta) > 0
        ? REAUTHORIZATION_REQUIRED_ERROR_MESSAGE
        : hasAuthorisedConsentWithZeroResourcesReason(meta)
          ? AUTHORISED_CONSENT_WITH_ZERO_RESOURCES_ERROR_MESSAGE
        : GENERIC_SYNC_ERROR_MESSAGE;

    return {
      message: error,
      error,
      meta: sanitizeSyncJobMeta(meta),
    };
  }

  if (status === SyncJobStatus.CANCELED) {
    return {
      message: CANCELED_SYNC_ERROR_MESSAGE,
      error: CANCELED_SYNC_ERROR_MESSAGE,
      meta: sanitizeSyncJobMeta(meta),
    };
  }

  return {
    message,
    error: null,
    meta: sanitizeSyncJobMeta(meta),
  };
}
