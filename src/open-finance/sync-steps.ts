import { prisma } from "@/lib/prisma";
import { formatBrazilDate } from "@/lib/date-utils";
import {
  getConsentList,
  Consent as ApiConsent,
  accountsApi,
  creditCardsApi,
  getAvailableResources,
  Transaction as ApiAccountTransaction,
  CreditCardTransaction as ApiCreditCardTransaction,
  type Resources,
} from "@/open-finance/api";
import {
  isExpectedBillTransactionsQueryLimitError,
  logOpenFinanceError,
} from "@/open-finance/helper";
import { markConsentResourcesUnavailable } from "@/open-finance/consent-resource-lifecycle";
import { serializeConsent } from "@/lib/serializers";
import type { SerializedConsent } from "@/lib/serializers";
import {
  isAfter,
  subMonths,
  subDays,
  format,
  differenceInDays,
} from "date-fns";
import {
  ConsentStatus,
  ResourceStatus,
  ResourceType,
  TransactionCreditDebitType,
  TransactionPersonType,
  CreditCardTransactionCreditDebitType,
  CreditCardTransactionFeeType,
  CreditCardTransactionOtherCreditsType,
  CreditCardTransactionPaymentType,
  CreditCardTransactionTransactionType,
  SyncMode,
} from "@prisma/client";
import {
  getLatestTransactionTimestampMs,
  shouldAdvanceCursor,
} from "@/lib/sync-cursor";
import {
  reconcileCreditCardBillIds,
  type BillIdCandidate,
} from "@/open-finance/credit-card-bill-reconciliation";
import {
  buildCreditCardProviderDedupeKey,
  isItauProvider,
  mergeProviderTransactionIds,
} from "@/open-finance/credit-card-transaction-dedupe";
import {
  buildItauAccountProviderDedupeKey,
  isItauProcessingAliasCandidate,
  isItauAccountProvider,
  mergeProviderTransactionIds as mergeAccountProviderTransactionIds,
  preferItauAccountAliasData,
  shouldMergeItauAccountAlias,
} from "@/open-finance/account-transaction-dedupe";
import { SyncTelemetry } from "@/lib/telemetry/sync-errors";
import {
  assertCompleteAccountDetails,
  assertCompleteCreditCardDetails,
  buildAccountDetailsSyncData,
  buildCreditCardDetailsSyncData,
  syncPaymentMethodsForCard,
} from "@/open-finance/resource-sync-helpers";
import {
  shouldReplaceUserAccountAccessConsent,
  type UserAccountAccessConsentCandidate,
} from "@/lib/user-account-access";
import axios from "axios";

export type SyncedAccount = {
  id: string;
  accountId: string;
  consentId: string;
  lastTransactionUpdate: Date | null;
  lastTransactionSync: Date | null;
  userId: string;
};

export type SyncedCreditCard = {
  id: string;
  creditCardAccountId: string;
  consentId: string;
  lastTransactionUpdate: Date | null;
  lastTransactionSync: Date | null;
  userId: string;
  billIds: string[];
};

type ConsentWithPermissions = {
  consentId: string;
  permissions: string[];
  brandId?: string | null;
  status?: ConsentStatus | null;
  statusUpdatedAt?: Date | null;
};

const ACCOUNT_PERMISSIONS_REQUIRED = [
  "ACCOUNTS_READ",
  "ACCOUNTS_BALANCES_READ",
  "ACCOUNTS_TRANSACTIONS_READ",
] as const;

const CREDIT_CARD_PERMISSIONS_REQUIRED = [
  "CREDIT_CARDS_ACCOUNTS_READ",
  "CREDIT_CARDS_ACCOUNTS_TRANSACTIONS_READ",
  "CREDIT_CARDS_ACCOUNTS_BILLS_READ",
  "CREDIT_CARDS_ACCOUNTS_BILLS_TRANSACTIONS_READ",
] as const;

const CREDIT_CARD_LIMITS_PERMISSIONS_REQUIRED = [
  "CREDIT_CARDS_ACCOUNTS_READ",
  "CREDIT_CARDS_ACCOUNTS_LIMITS_READ",
] as const;

const MAX_TRANSACTION_PAGES = 100;
const CREDIT_CARD_TRANSACTION_LOOKUP_CHUNK_SIZE = 1000;
const CREDIT_CARD_TRANSACTION_PERSIST_CHUNK_SIZE = 1000;
const DETAIL_FETCH_BATCH_SIZE = 5;
const DETAILS_FRESHNESS_DAYS = 7;
const BILL_RECONCILIATION_DUE_DATE_WINDOW_DAYS = 40;
const ACCESS_UPDATE_CHUNK_SIZE = 20;
const ACCESS_BATCH_TRANSACTION_TIMEOUT_MS = 10_000;

type BillIdReconciliationLogSource = "new_bills" | "card_transactions";

type BillIdReconciliationLogPayload = {
  event: "billId_reconciliation";
  source: BillIdReconciliationLogSource;
  reconciledBillIds: number;
  reconciledBillPlaceholders: number;
};

function logBillIdReconciliation(payload: BillIdReconciliationLogPayload) {
  console.log(JSON.stringify(payload));
}

type ExistingCreditCardTransactionForDedupe = {
  id: string;
  transactionId: string;
  providerDedupeKey: string | null;
  providerTransactionIds: string[];
  billId: string | null;
  creditCardBillId: string | null;
};

const CREDIT_CARD_TRANSACTION_DEDUPE_SELECT = {
  id: true,
  transactionId: true,
  providerDedupeKey: true,
  providerTransactionIds: true,
  billId: true,
  creditCardBillId: true,
} as const;

function getCreditCardTransactionTimestampMs(
  transaction: ApiCreditCardTransaction
) {
  const time = new Date(transaction.transactionDateTime).getTime();
  return Number.isNaN(time) ? 0 : time;
}

type ExistingAccountTransactionForDedupe = {
  id: string;
  transactionId: string;
  providerDedupeKey: string | null;
  providerTransactionIds: string[];
  completedAuthorisedPaymentType: string;
  creditDebitType: TransactionCreditDebitType;
  transactionName: string;
  type: string;
  amount: number;
  currency: string;
  transactionDateTime: Date;
  accountId: string;
  accountDbId: string;
  partieCnpjCpf: string | null;
  partiePersonType: TransactionPersonType | null;
  partieCompeCode: string | null;
  partieBranchCode: string | null;
  partieNumber: string | null;
  partieCheckDigit: string | null;
};

function captureSyncStepError(
  error: unknown,
  stage: string,
  extra?: Record<string, unknown>,
  severity: "fatal" | "non-fatal" | "warning" = "non-fatal"
) {
  SyncTelemetry.captureStepError(stage, error, extra, severity);
}

function isUniqueConstraintError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

function sanitizeNextLinkForTelemetry(nextLink: string) {
  try {
    const parsed = new URL(nextLink);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    const withoutHash = nextLink.split("#")[0] ?? nextLink;
    return withoutHash.split("?")[0] ?? withoutHash;
  }
}

function startOfUtcDay(date: Date) {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
}

function startOfBrazilDayAsUtcDay(date: Date = new Date()) {
  return new Date(`${formatBrazilDate(date, "yyyy-MM-dd")}T00:00:00Z`);
}

function parseBillPostDate(value?: string | null) {
  if (!value) {
    return null;
  }

  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function isFresh(
  lastSync: Date | null,
  freshnessDays: number,
  nowUtcDay: Date = startOfUtcDay(new Date())
) {
  if (!lastSync) return false;
  const threshold = subDays(nowUtcDay, freshnessDays);
  return startOfUtcDay(new Date(lastSync)) > threshold;
}

function isStaleByUtcDay(
  lastSyncedAt: Date | null,
  freshnessDays: number,
  nowUtcDay: Date
): boolean {
  return !isFresh(lastSyncedAt, freshnessDays, nowUtcDay);
}

function isBillDueDateWithinReconciliationWindow(
  dueDate: Date,
  cutoffUtcDay: Date
) {
  return startOfUtcDay(dueDate) >= cutoffUtcDay;
}

type PersistedBillDueDate = {
  billId: string;
  dueDate?: Date | null;
};

function getBillDueDateWindowCutoffUtcDay(now: Date = new Date()) {
  return subDays(
    startOfBrazilDayAsUtcDay(now),
    BILL_RECONCILIATION_DUE_DATE_WINDOW_DAYS
  );
}

function filterBillIdsWithinDueDateWindow(
  billIds: string[],
  persistedBills: PersistedBillDueDate[],
  cutoffUtcDay: Date,
  opts: { includeMissingDueDate?: boolean } = {}
) {
  const includeMissingDueDate = opts.includeMissingDueDate ?? true;
  const uniqueBillIds = Array.from(new Set(billIds));
  const persistedBillsById = new Map(
    persistedBills.map(bill => [bill.billId, bill])
  );
  const billIdsWithinWindow: string[] = [];
  let skippedOutOfWindowBills = 0;

  for (const billId of uniqueBillIds) {
    const persistedBill = persistedBillsById.get(billId);
    if (!persistedBill?.dueDate) {
      if (includeMissingDueDate) {
        billIdsWithinWindow.push(billId);
      }
      continue;
    }

    if (
      !isBillDueDateWithinReconciliationWindow(
        persistedBill.dueDate,
        cutoffUtcDay
      )
    ) {
      skippedOutOfWindowBills++;
      continue;
    }

    billIdsWithinWindow.push(billId);
  }

  return { billIdsWithinWindow, skippedOutOfWindowBills };
}

function logExpectedBillTransactionsQueryLimit(
  operation: string,
  error: unknown
) {
  logOpenFinanceError(operation, error, {
    expectedError: "bill_transactions_query_limit",
  });
}

type ExistingResourceDetails = {
  detailsSyncedAt: Date | null;
};

function shouldRefreshResourceDetails(
  existing: ExistingResourceDetails | undefined,
  freshnessDays: number,
  nowUtcDay: Date
) {
  if (!existing) return true;
  return isStaleByUtcDay(existing.detailsSyncedAt, freshnessDays, nowUtcDay);
}

function hasRequiredPermissions(
  consent: { permissions?: string[] },
  required: readonly string[]
) {
  const consentPerms = consent.permissions ?? [];
  return required.every(permission => consentPerms.includes(permission));
}

export type ResourceInventoryEntry = {
  consentId: string;
  resourceId: string;
  type: ResourceType;
  status: ResourceStatus;
};

export type ResourcesInventorySummary = {
  byConsent: Map<string, ResourceInventoryEntry[]>;
  resourcesSynced: number;
  resourcesAvailableAccounts: number;
  resourcesAvailableCards: number;
  resourcesUnavailable: number;
  hadRefreshFailures: boolean;
  refreshFailedConsentIds: string[];
  reauthorizationRequiredConsentIds: string[];
};

type SyncAccountDetailsResult = {
  synced: number;
  failed: number;
  skippedFresh: number;
  accounts: SyncedAccount[];
  rejectedConsentIds: string[];
};

type SyncCreditCardDetailsResult = {
  synced: number;
  failed: number;
  skippedFresh: number;
  creditCards: SyncedCreditCard[];
  rejectedConsentIds: string[];
};

type ExistingUserAccountAccessRow = {
  accountId: string;
  accountDbId: string;
  consentId: string;
  account: {
    brandId: string;
  };
  consent: {
    status: ConsentStatus | null;
    statusUpdateDateTime: Date | null;
  } | null;
};

const VALID_RESOURCE_TYPES = new Set<string>(Object.values(ResourceType));
const VALID_RESOURCE_STATUSES = new Set<string>(Object.values(ResourceStatus));

function extractResources(response: unknown): Resources[] {
  if (Array.isArray(response)) {
    return response as Resources[];
  }
  const data = (response as { data?: Resources[] } | null)?.data;
  return Array.isArray(data) ? data : [];
}

function normalizeResourceInventoryEntry(
  consentId: string,
  resource: Resources
): ResourceInventoryEntry | null {
  if (!VALID_RESOURCE_TYPES.has(resource.type)) {
    const error = new Error("Unknown resource type returned by provider");
    captureSyncStepError(
      error,
      "syncResourcesInventoryForConsents.unknownResourceType",
      {
        consentId,
        resourceId: resource.resourceId,
        resourceType: resource.type,
      },
      "warning"
    );
    console.warn("Skipping unsupported resource type", {
      resourceType: resource.type,
    });
    return null;
  }

  if (!VALID_RESOURCE_STATUSES.has(resource.status)) {
    const error = new Error("Unknown resource status returned by provider");
    captureSyncStepError(
      error,
      "syncResourcesInventoryForConsents.unknownResourceStatus",
      {
        consentId,
        resourceId: resource.resourceId,
        resourceStatus: resource.status,
      },
      "warning"
    );
    console.warn("Skipping unsupported resource status", {
      resourceStatus: resource.status,
    });
    return null;
  }

  return {
    consentId,
    resourceId: resource.resourceId,
    type: resource.type,
    status: resource.status,
  };
}

function getAvailableResourcesByType(
  resources: ResourceInventoryEntry[],
  type: ResourceType
) {
  return resources.filter(
    resource =>
      resource.type === type && resource.status === ResourceStatus.AVAILABLE
  );
}

const REFRESH_TOKEN_REAUTHORIZATION_CODE = "FALHA_FLUXO_REFRESH_TOKEN";

type RefreshFailureErrorSource =
  | "provider_code"
  | "provider_errors"
  | "http_status"
  | "error_message"
  | "unknown";

type RefreshFailureClassification = {
  kind: "refresh_failed" | "reauthorization_required";
  providerCode: string | null;
  errorSource: RefreshFailureErrorSource;
};

function parseProviderCodeFromError(error: unknown): {
  providerCode: string | null;
  errorSource: RefreshFailureErrorSource;
} {
  const responseData = axios.isAxiosError(error) ? error.response?.data : null;

  if (responseData && typeof responseData === "object") {
    const directCode = (responseData as { code?: unknown }).code;
    if (typeof directCode === "string" && directCode.length > 0) {
      return { providerCode: directCode, errorSource: "provider_code" };
    }

    const nestedErrors = (responseData as { errors?: unknown }).errors;
    if (Array.isArray(nestedErrors)) {
      let firstNestedCode: string | null = null;
      for (const nestedError of nestedErrors) {
        if (!nestedError || typeof nestedError !== "object") continue;
        const nestedCode = (nestedError as { code?: unknown }).code;
        if (typeof nestedCode === "string" && nestedCode.length > 0) {
          if (nestedCode === REFRESH_TOKEN_REAUTHORIZATION_CODE) {
            return { providerCode: nestedCode, errorSource: "provider_errors" };
          }
          if (!firstNestedCode) {
            firstNestedCode = nestedCode;
          }
        }
      }
      if (firstNestedCode) {
        return {
          providerCode: firstNestedCode,
          errorSource: "provider_errors",
        };
      }
    }
  }

  if (axios.isAxiosError(error) && typeof error.response?.status === "number") {
    return {
      providerCode: null,
      errorSource: "http_status",
    };
  }

  if (error instanceof Error && error.message.length > 0) {
    return { providerCode: null, errorSource: "error_message" };
  }

  return { providerCode: null, errorSource: "unknown" };
}

function classifyResourcesRefreshFailure(
  error: unknown
): RefreshFailureClassification {
  const { providerCode, errorSource } = parseProviderCodeFromError(error);
  if (isLikelyReauthorizationRequiredError(error)) {
    return {
      kind: "reauthorization_required",
      providerCode,
      errorSource,
    };
  }

  return {
    kind: "refresh_failed",
    providerCode,
    errorSource,
  };
}

function isLikelyReauthorizationRequiredError(error: unknown) {
  const { providerCode } = parseProviderCodeFromError(error);
  if (providerCode === REFRESH_TOKEN_REAUTHORIZATION_CODE) {
    return true;
  }

  if (axios.isAxiosError(error) && error.response?.status === 401) {
    return true;
  }

  const errMsg =
    error instanceof Error
      ? error.message.toLowerCase()
      : String(error).toLowerCase();

  const hasAuthTokenSignal =
    errMsg.includes("unauthorized") ||
    errMsg.includes("unauthorised") ||
    errMsg.includes("invalid token") ||
    errMsg.includes("invalid_token") ||
    errMsg.includes("invalid grant") ||
    errMsg.includes("invalid_grant") ||
    errMsg.includes("token expired") ||
    errMsg.includes("expired token") ||
    (errMsg.includes("token") && errMsg.includes("expired"));

  return errMsg.includes("401") || hasAuthTokenSignal;
}

function shouldForceRejectConsentFromError(error: unknown) {
  return isLikelyReauthorizationRequiredError(error);
}

async function rejectConsentAndInvalidateResources(
  consentId: string,
  stage: string
) {
  try {
    const invalidatedCount = await prisma.$transaction(async tx => {
      await tx.consent.update({
        where: { consentId },
        data: {
          status: ConsentStatus.REJECTED,
          statusUpdateDateTime: new Date(),
        },
      });

      return markConsentResourcesUnavailable(consentId, tx);
    });

    console.info("Consent was set to REJECTED; resources invalidated", {
      stage,
      invalidatedCount,
    });
    if (invalidatedCount === 0) {
      console.warn(
        "Consent was rejected with no active resources to invalidate",
        { stage }
      );
    }

    return { ok: true as const, invalidatedCount };
  } catch (error) {
    captureSyncStepError(
      error,
      "rejectConsentAndInvalidateResources.transaction",
      { consentId, stage },
      "warning"
    );
    console.warn("Failed to reject consent and invalidate resources", {
      stage,
    });
    return { ok: false as const, invalidatedCount: 0 };
  }
}

export function buildResourceWorksetKey(consentId: string, resourceId: string) {
  return `${consentId}:${resourceId}`;
}

export function buildAvailableResourceKeySet(
  resourceInventoryByConsent: Map<string, ResourceInventoryEntry[]>,
  type: ResourceType
) {
  const keys = new Set<string>();
  resourceInventoryByConsent.forEach((resources, consentId) => {
    for (const resource of getAvailableResourcesByType(resources, type)) {
      keys.add(buildResourceWorksetKey(consentId, resource.resourceId));
    }
  });
  return keys;
}

export async function syncResourcesInventoryForConsents(
  consentIds: string[],
  options: { jobId?: string } = {}
): Promise<ResourcesInventorySummary> {
  const CONSENT_BATCH_SIZE = 3;
  const uniqueConsentIds = Array.from(new Set(consentIds));
  const byConsent = new Map<string, ResourceInventoryEntry[]>();
  let resourcesSynced = 0;
  let resourcesAvailableAccounts = 0;
  let resourcesAvailableCards = 0;
  let resourcesUnavailable = 0;
  const refreshFailedConsentIds: string[] = [];
  const reauthorizationRequiredConsentIds: string[] = [];

  for (let i = 0; i < uniqueConsentIds.length; i += CONSENT_BATCH_SIZE) {
    const consentBatch = uniqueConsentIds.slice(i, i + CONSENT_BATCH_SIZE);
    const batchResults = await Promise.all(
      consentBatch.map(async consentId => {
        try {
          const resourcesResponse = await getAvailableResources(consentId);
          const resources = extractResources(resourcesResponse);
          const normalizedResources = resources
            .map(resource =>
              normalizeResourceInventoryEntry(consentId, resource)
            )
            .filter(
              (resource): resource is ResourceInventoryEntry => !!resource
            );
          const resourcesById = new Map(
            normalizedResources.map(
              resource => [resource.resourceId, resource] as const
            )
          );
          const snapshot = Array.from(resourcesById.values());
          const snapshotIds = snapshot.map(resource => resource.resourceId);

          const transactionResults = await prisma.$transaction([
            ...snapshot.map(resource =>
              prisma.resource.upsert({
                where: {
                  consentId_resourceId: {
                    consentId,
                    resourceId: resource.resourceId,
                  },
                },
                create: {
                  consentId: resource.consentId,
                  resourceId: resource.resourceId,
                  type: resource.type,
                  status: resource.status,
                },
                update: {
                  type: resource.type,
                  status: resource.status,
                },
              })
            ),
            prisma.resource.updateMany({
              where: {
                consentId,
                ...(snapshotIds.length > 0
                  ? { resourceId: { notIn: snapshotIds } }
                  : {}),
              },
              data: { status: ResourceStatus.UNAVAILABLE },
            }),
          ]);

          const updateManyResult = transactionResults[
            transactionResults.length - 1
          ] as { count: number } | undefined;

          const availableAccounts = snapshot.filter(
            resource =>
              resource.status === ResourceStatus.AVAILABLE &&
              resource.type === ResourceType.ACCOUNT
          ).length;
          const availableCards = snapshot.filter(
            resource =>
              resource.status === ResourceStatus.AVAILABLE &&
              resource.type === ResourceType.CREDIT_CARD_ACCOUNT
          ).length;
          const unavailableFromSnapshot = snapshot.filter(
            resource => resource.status === ResourceStatus.UNAVAILABLE
          ).length;

          return {
            consentId,
            resources: snapshot.map(resource => ({
              consentId: resource.consentId,
              resourceId: resource.resourceId,
              type: resource.type,
              status: resource.status,
            })),
            resourcesSynced: snapshot.length,
            resourcesAvailableAccounts: availableAccounts,
            resourcesAvailableCards: availableCards,
            resourcesUnavailable:
              unavailableFromSnapshot + (updateManyResult?.count ?? 0),
            refreshFailed: false,
            reauthorizationRequired: false,
          };
        } catch (error) {
          const classification = classifyResourcesRefreshFailure(error);
          if (shouldForceRejectConsentFromError(error)) {
            const rejectResult = await rejectConsentAndInvalidateResources(
              consentId,
              "resources refresh"
            );
            captureSyncStepError(
              error,
              classification.kind === "reauthorization_required"
                ? "syncResourcesInventoryForConsents.reauthorizationRequired"
                : "syncResourcesInventoryForConsents.terminalAuthFailure",
              {
                consentId,
                jobId: options.jobId,
                providerCode: classification.providerCode,
                errorSource: classification.errorSource,
                invalidationSucceeded: rejectResult.ok,
              },
              "warning"
            );

            if (rejectResult.ok) {
              return {
                consentId,
                resources: [],
                resourcesSynced: 0,
                resourcesAvailableAccounts: 0,
                resourcesAvailableCards: 0,
                resourcesUnavailable: rejectResult.invalidatedCount,
                refreshFailed: true,
                reauthorizationRequired:
                  classification.kind === "reauthorization_required",
              };
            }
          }

          captureSyncStepError(
            error,
            "syncResourcesInventoryForConsents.getAvailableResources",
            { consentId },
            "warning"
          );
          console.warn(
            "Resource inventory refresh failed; using persisted snapshot.",
            error
          );

          const persistedResources = await prisma.resource.findMany({
            where: { consentId },
            select: {
              consentId: true,
              resourceId: true,
              type: true,
              status: true,
            },
          });

          return {
            consentId,
            resources: persistedResources,
            resourcesSynced: 0,
            resourcesAvailableAccounts: persistedResources.filter(
              resource =>
                resource.status === ResourceStatus.AVAILABLE &&
                resource.type === ResourceType.ACCOUNT
            ).length,
            resourcesAvailableCards: persistedResources.filter(
              resource =>
                resource.status === ResourceStatus.AVAILABLE &&
                resource.type === ResourceType.CREDIT_CARD_ACCOUNT
            ).length,
            resourcesUnavailable: persistedResources.filter(
              resource => resource.status === ResourceStatus.UNAVAILABLE
            ).length,
            refreshFailed: true,
            reauthorizationRequired: false,
          };
        }
      })
    );

    for (const result of batchResults) {
      byConsent.set(result.consentId, result.resources);
      resourcesSynced += result.resourcesSynced;
      resourcesAvailableAccounts += result.resourcesAvailableAccounts;
      resourcesAvailableCards += result.resourcesAvailableCards;
      resourcesUnavailable += result.resourcesUnavailable;
      if (result.refreshFailed) {
        refreshFailedConsentIds.push(result.consentId);
      }
      if (result.reauthorizationRequired) {
        reauthorizationRequiredConsentIds.push(result.consentId);
      }
    }
  }

  return {
    byConsent,
    resourcesSynced,
    resourcesAvailableAccounts,
    resourcesAvailableCards,
    resourcesUnavailable,
    hadRefreshFailures: refreshFailedConsentIds.length > 0,
    refreshFailedConsentIds,
    reauthorizationRequiredConsentIds,
  };
}

async function handlePotentiallyUnhealthyConsent(
  consent: { consentId: string },
  error: unknown,
  stage: string,
  rejectedConsentIds?: Set<string>
) {
  if (!shouldForceRejectConsentFromError(error)) {
    return;
  }

  if (rejectedConsentIds?.has(consent.consentId)) {
    return;
  }

  rejectedConsentIds?.add(consent.consentId);
  const rejectResult = await rejectConsentAndInvalidateResources(
    consent.consentId,
    stage
  );
  if (!rejectResult.ok) {
    rejectedConsentIds?.delete(consent.consentId);
  }
}

async function invalidateConsentResourcesForNonAuthorisedStatus(
  consentId: string,
  status: ConsentStatus | null,
  stage: string
) {
  if (status === ConsentStatus.AUTHORISED) {
    return;
  }

  try {
    const invalidatedCount = await markConsentResourcesUnavailable(consentId);
    if (invalidatedCount === 0) {
      console.warn(
        "Non-authorised consent had no active resources to invalidate",
        { status, stage }
      );
      return;
    }

    console.info("Invalidated resources for non-authorised consent", {
      status,
      stage,
      invalidatedCount,
    });
  } catch (error) {
    captureSyncStepError(
      error,
      "syncConsentsForUser.invalidateConsentResources",
      { consentId, status, stage },
      "warning"
    );
  }
}

export async function syncConsentsForUser(cpf: string, userId: string) {
  let apiConsents: ApiConsent[] = [];
  apiConsents = await getConsentList(cpf);
  let failedProcessingCount = 0;
  let lastProcessingError: unknown = null;

  const processableConsents = apiConsents.filter(consent =>
    Boolean(consent.statusUpdateDateTime)
  );
  const skippedWithoutStatusUpdateDateTimeCount =
    apiConsents.length - processableConsents.length;

  if (skippedWithoutStatusUpdateDateTimeCount > 0) {
    console.warn("CONSENTS_SKIPPED_WITHOUT_STATUS_UPDATE_DATETIME", {
      userId,
      totalConsentsFromApi: apiConsents.length,
      skippedCount: skippedWithoutStatusUpdateDateTimeCount,
    });
  }

  const results = await Promise.all(
    processableConsents.map(async apiConsent => {
      try {
        const existingConsent = await prisma.consent.findUnique({
          where: { consentId: apiConsent.id },
        });

        const baseData = {
          permissions: apiConsent.permissions,
          creationDateTime: new Date(apiConsent.creationDateTime),
          ...(apiConsent.expirationDateTime !== undefined && {
            expirationDateTime: apiConsent.expirationDateTime
              ? new Date(apiConsent.expirationDateTime)
              : null,
          }),
          loggedUserDocumentId: apiConsent.loggedUser.document.identification,
          loggedUserRel: apiConsent.loggedUser.document.rel,
          kind: apiConsent.kind,
          brandId: apiConsent.brandId,
          clientId: apiConsent.clientId,
          organizationName: apiConsent.organizationName,
          organizationLogo: apiConsent.organizationLogo,
          consentTerm: apiConsent.consentTerm,
          consentTermUnit: apiConsent.consentTermUnit,
        };

        // Only overwrite status if newer
        if (
          existingConsent &&
          existingConsent.statusUpdateDateTime &&
          isAfter(
            existingConsent.statusUpdateDateTime,
            new Date(apiConsent.statusUpdateDateTime)
          )
        ) {
          await invalidateConsentResourcesForNonAuthorisedStatus(
            existingConsent.consentId,
            existingConsent.status,
            "existing-newer-status"
          );
          return serializeConsent(existingConsent);
        }

        const result = await prisma.consent.upsert({
          where: { consentId: apiConsent.id },
          create: {
            userId,
            consentId: apiConsent.id,
            consentIdUrn: apiConsent.consentId,
            createdAt: new Date(apiConsent.creationDateTime),
            status: apiConsent.status as ConsentStatus,
            statusUpdateDateTime: new Date(apiConsent.statusUpdateDateTime),
            ...baseData,
          },
          update: {
            status: apiConsent.status as ConsentStatus,
            statusUpdateDateTime: new Date(apiConsent.statusUpdateDateTime),
            ...baseData,
          },
        });

        await invalidateConsentResourcesForNonAuthorisedStatus(
          result.consentId,
          result.status,
          "upserted-status"
        );

        return serializeConsent(result);
      } catch (error) {
        failedProcessingCount += 1;
        lastProcessingError = error;
        captureSyncStepError(
          error,
          "syncConsentsForUser.consent",
          {
            userId,
            consentId: apiConsent.id,
          },
          "warning"
        );
        return null;
      }
    })
  );

  const consents = results.filter((consent): consent is SerializedConsent =>
    Boolean(consent)
  );
  const synced = consents.length;

  if (
    processableConsents.length > 0 &&
    failedProcessingCount === processableConsents.length
  ) {
    throw (
      lastProcessingError ??
      new Error("All processable consents failed during sync")
    );
  }

  return {
    synced,
    failed: apiConsents.length - synced,
    consents,
  };
}

export async function syncAccountDetailsForUser(
  approvedConsents: ConsentWithPermissions[],
  userId: string,
  resourceInventoryByConsent?: Map<string, ResourceInventoryEntry[]>
): Promise<SyncAccountDetailsResult> {
  let totalSynced = 0;
  let totalFailed = 0;
  let totalSkippedFresh = 0;
  const allAccountsById = new Map<string, SyncedAccount>();
  const now = new Date();
  const nowUtcDay = startOfUtcDay(now);
  const rejectedConsentIds = new Set<string>();
  const existingAccounts = await prisma.account.findMany({
    where: {
      // Avoid scanning the entire global accounts table on every user sync.
      userAccesses: { some: { userId } },
    },
    select: {
      id: true,
      accountId: true,
      brandId: true,
      detailsSyncedAt: true,
      lastTransactionUpdate: true,
      lastTransactionSync: true,
    },
  });
  const existingAccountById: Map<string, (typeof existingAccounts)[number]> =
    new Map(
      existingAccounts.map(account => [
        `${account.brandId}:${account.accountId}`,
        account,
      ])
    );
  const existingAccountByDbId: Map<string, (typeof existingAccounts)[number]> =
    new Map(existingAccounts.map(account => [account.id, account]));

  const accountConsents = approvedConsents
    .filter(consent =>
      hasRequiredPermissions(consent, ACCOUNT_PERMISSIONS_REQUIRED)
    )
    .sort((a, b) => {
      const aUpdatedAt =
        (a.statusUpdatedAt as Date | null | undefined)?.getTime() ?? 0;
      const bUpdatedAt =
        (b.statusUpdatedAt as Date | null | undefined)?.getTime() ?? 0;
      return aUpdatedAt - bUpdatedAt;
    });

  const accountResourcesByConsent = new Map<string, ResourceInventoryEntry[]>();
  for (const consent of accountConsents) {
    const consentResources =
      resourceInventoryByConsent?.get(consent.consentId) ??
      (await prisma.resource.findMany({
        where: { consentId: consent.consentId },
        select: {
          consentId: true,
          resourceId: true,
          type: true,
          status: true,
        },
      }));

    accountResourcesByConsent.set(
      consent.consentId,
      getAvailableResourcesByType(consentResources, ResourceType.ACCOUNT)
    );
  }

  const accountIdsForAccessPrefetch = Array.from(
    new Set(
      Array.from(accountResourcesByConsent.values()).flatMap(resources =>
        resources.map(resource => resource.resourceId)
      )
    )
  );

  const existingAccessByAccountId = new Map<
    string,
    ExistingUserAccountAccessRow
  >();
  if (accountIdsForAccessPrefetch.length > 0) {
    try {
      const existingAccessRows = await prisma.userAccountAccess.findMany({
        where: {
          userId,
          accountId: {
            in: accountIdsForAccessPrefetch,
          },
        },
        select: {
          accountId: true,
          accountDbId: true,
          consentId: true,
          account: {
            select: { brandId: true },
          },
          consent: {
            select: {
              status: true,
              statusUpdateDateTime: true,
            },
          },
        },
      });

      for (const row of existingAccessRows) {
        if (!row.account?.brandId) {
          captureSyncStepError(
            new Error("Missing brandId for prefetched account access"),
            "syncAccountDetailsForUser.accessPrefetchMissingBrandId",
            { userId },
            "warning"
          );
          continue;
        }
        const rowAccountKey = `${row.account.brandId}:${row.accountId}`;
        existingAccessByAccountId.set(rowAccountKey, row);
      }
    } catch (error) {
      captureSyncStepError(error, "syncAccountDetailsForUser.accessPrefetch", {
        userId,
        accountCount: accountIdsForAccessPrefetch.length,
      });
      throw error;
    }
  }

  const winningAccessByAccountId = new Map<
    string,
    UserAccountAccessConsentCandidate
  >();
  for (const [accountId, access] of existingAccessByAccountId.entries()) {
    winningAccessByAccountId.set(accountId, {
      consentId: access.consentId,
      consentStatus: access.consent?.status ?? null,
      consentStatusUpdatedAt: access.consent?.statusUpdateDateTime ?? null,
    });
  }

  const candidateAccounts = new Set<string>();
  const allowedConsentIds = new Set(
    accountConsents.map(consent => consent.consentId)
  );
  let skippedDueToRejected = 0;

  for (const consent of accountConsents) {
    const accountResources =
      accountResourcesByConsent.get(consent.consentId) ?? [];

    for (let i = 0; i < accountResources.length; i += DETAIL_FETCH_BATCH_SIZE) {
      if (rejectedConsentIds.has(consent.consentId)) {
        break;
      }
      const batch = accountResources.slice(i, i + DETAIL_FETCH_BATCH_SIZE);
      const results = await Promise.all(
        batch.map(async resource => {
          if (rejectedConsentIds.has(consent.consentId)) {
            return { ok: false as const, skippedDueToRejected: true as const };
          }

          if (!consent.brandId) {
            captureSyncStepError(
              new Error("Missing brandId for account sync consent"),
              "syncAccountDetailsForUser.missingBrandId",
              { userId, consentId: consent.consentId },
              "warning"
            );
            return { ok: false as const };
          }

          const scopedBrandId = consent.brandId;
          const accountKey = `${scopedBrandId}:${resource.resourceId}`;
          const existingAccount = existingAccountById.get(accountKey);
          const shouldRefreshDetails = shouldRefreshResourceDetails(
            existingAccount,
            DETAILS_FRESHNESS_DAYS,
            nowUtcDay
          );

          let accountRecord = existingAccount;

          try {
            if (shouldRefreshDetails) {
              if (rejectedConsentIds.has(consent.consentId)) {
                return {
                  ok: false as const,
                  skippedDueToRejected: true as const,
                };
              }
              const accountDetails = await accountsApi.getAccountById(
                consent.consentId,
                resource.resourceId
              );
              if (rejectedConsentIds.has(consent.consentId)) {
                return {
                  ok: false as const,
                  skippedDueToRejected: true as const,
                };
              }
              assertCompleteAccountDetails(accountDetails, resource.resourceId);
              const accountData = buildAccountDetailsSyncData(accountDetails);

              if (rejectedConsentIds.has(consent.consentId)) {
                return {
                  ok: false as const,
                  skippedDueToRejected: true as const,
                };
              }
              accountRecord = await prisma.account.upsert({
                where: {
                  brandId_accountId: {
                    brandId: scopedBrandId,
                    accountId: resource.resourceId,
                  },
                },
                create: {
                  accountId: resource.resourceId,
                  brandId: scopedBrandId,
                  brandName: null,
                  companyCnpj: null,
                  ...accountData,
                  availableAmount: 0,
                  availableAmountCurrency: "BRL",
                  blockedAmount: 0,
                  blockedAmountCurrency: "BRL",
                  automaticallyInvestedAmount: 0,
                  automaticallyInvestedAmountCurrency: "BRL",
                  balanceUpdateDateTime: null,
                  detailsSyncedAt: now,
                },
                update: {
                  ...accountData,
                  detailsSyncedAt: now,
                },
              });
            }

            if (rejectedConsentIds.has(consent.consentId)) {
              return {
                ok: false as const,
                skippedDueToRejected: true as const,
              };
            }

            if (!accountRecord) {
              throw new Error(
                `Unable to resolve account ${resource.resourceId} for user access link`
              );
            }
            existingAccountById.set(accountKey, accountRecord);
            existingAccountByDbId.set(accountRecord.id, accountRecord);

            const incomingAccess: UserAccountAccessConsentCandidate = {
              consentId: consent.consentId,
              consentStatus: consent.status,
              consentStatusUpdatedAt:
                (consent.statusUpdatedAt as Date | null | undefined) ?? null,
            };
            const existingWinner = winningAccessByAccountId.get(accountKey);
            const winner =
              existingWinner &&
              !shouldReplaceUserAccountAccessConsent({
                existing: existingWinner,
                incoming: incomingAccess,
              })
                ? existingWinner
                : incomingAccess;
            winningAccessByAccountId.set(accountKey, winner);
            candidateAccounts.add(accountKey);

            return {
              ok: true as const,
              account: accountRecord,
              accessConsentId: winner.consentId,
              skippedFresh: !shouldRefreshDetails as boolean,
            };
          } catch (error) {
            captureSyncStepError(error, "syncAccountDetailsForUser.resource", {
              userId,
              consentId: consent.consentId,
              resourceId: resource.resourceId,
            });
            await handlePotentiallyUnhealthyConsent(
              consent,
              error,
              "account fetch",
              rejectedConsentIds
            );
            console.debug(
              `Error syncing account ${resource.resourceId}:`,
              error
            );
            return { ok: false as const };
          }
        })
      );

      for (const result of results) {
        if (!result.ok) {
          if (result.skippedDueToRejected) {
            skippedDueToRejected++;
            continue;
          }
          totalFailed++;
          continue;
        }

        if (result.skippedFresh) {
          totalSkippedFresh++;
        } else {
          totalSynced++;
        }

        const account = result.account;
        if (!account) {
          totalFailed++;
          continue;
        }

        allAccountsById.set(account.id, {
          id: account.id,
          accountId: account.accountId,
          consentId: result.accessConsentId,
          lastTransactionUpdate: account.lastTransactionUpdate,
          lastTransactionSync: account.lastTransactionSync,
          userId,
        });
      }
    }
  }

  let created = 0;
  let updated = 0;
  let unchanged = 0;

  if (candidateAccounts.size > 0) {
    const createRows: Array<{
      userId: string;
      accountId: string;
      accountDbId: string;
      consentId: string;
    }> = [];
    const updateRowsByAccountDbId = new Map<
      string,
      { accountDbId: string; consentId: string; previousConsentId: string }
    >();

    for (const accountKey of candidateAccounts) {
      const winner = winningAccessByAccountId.get(accountKey);
      if (!winner) {
        continue;
      }
      if (!allowedConsentIds.has(winner.consentId)) {
        const ownershipError = new Error(
          "Winner consent not scoped to current user in access batch"
        );
        captureSyncStepError(
          ownershipError,
          "syncAccountDetailsForUser.invalidAccessWinner",
          {
            userId,
            candidateAccountCount: candidateAccounts.size,
            allowedConsentCount: allowedConsentIds.size,
            hasAccountKey: Boolean(accountKey),
            consentId: winner.consentId,
          },
          "warning"
        );
        console.warn(
          "[syncAccountDetailsForUser] skipped invalid winner consent"
        );
        continue;
      }

      const account = existingAccountById.get(accountKey);
      if (!account) {
        continue;
      }

      const existing = existingAccessByAccountId.get(accountKey);
      if (!existing) {
        createRows.push({
          userId,
          accountId: account.accountId,
          accountDbId: account.id,
          consentId: winner.consentId,
        });
        continue;
      }

      if (existing.consentId !== winner.consentId) {
        updateRowsByAccountDbId.set(account.id, {
          accountDbId: account.id,
          consentId: winner.consentId,
          previousConsentId: existing.consentId,
        });
      }
    }

    try {
      if (createRows.length > 0) {
        const createManyResult = await prisma.userAccountAccess.createMany({
          data: createRows,
          skipDuplicates: true,
        });
        created = createManyResult.count;

        const persistedCreateRows = await prisma.userAccountAccess.findMany({
          where: {
            userId,
            accountDbId: { in: createRows.map(row => row.accountDbId) },
          },
          select: {
            accountId: true,
            accountDbId: true,
            consentId: true,
            consent: {
              select: {
                status: true,
                statusUpdateDateTime: true,
              },
            },
          },
        });

        for (const persistedRow of persistedCreateRows) {
          const account = existingAccountByDbId.get(persistedRow.accountDbId);
          const accountKey = account
            ? `${account.brandId}:${account.accountId}`
            : "";
          const winner = winningAccessByAccountId.get(accountKey);
          if (!winner || winner.consentId === persistedRow.consentId) {
            continue;
          }
          if (!allowedConsentIds.has(winner.consentId)) {
            continue;
          }
          updateRowsByAccountDbId.set(persistedRow.accountDbId, {
            accountDbId: persistedRow.accountDbId,
            consentId: winner.consentId,
            previousConsentId: persistedRow.consentId,
          });
        }
      }

      const updateRows = Array.from(updateRowsByAccountDbId.values());
      if (updateRows.length > 0) {
        for (let i = 0; i < updateRows.length; i += ACCESS_UPDATE_CHUNK_SIZE) {
          const updateChunk = updateRows.slice(i, i + ACCESS_UPDATE_CHUNK_SIZE);
          const updateResults = await prisma.$transaction(
            async tx =>
              Promise.all(
                updateChunk.map(updateAccess =>
                  tx.userAccountAccess.updateMany({
                    where: {
                      userId,
                      accountDbId: updateAccess.accountDbId,
                      consentId: updateAccess.previousConsentId,
                    },
                    data: { consentId: updateAccess.consentId },
                  })
                )
              ),
            { timeout: ACCESS_BATCH_TRANSACTION_TIMEOUT_MS }
          );
          updated += updateResults.reduce(
            (sum, result) => sum + result.count,
            0
          );
        }
      }
    } catch (error) {
      captureSyncStepError(
        error,
        "syncAccountDetailsForUser.accessBatchPersist",
        {
          userId,
          candidateAccounts: candidateAccounts.size,
          createCount: createRows.length,
          updateCount: updateRowsByAccountDbId.size,
        }
      );
      throw error;
    }

    unchanged = candidateAccounts.size - created - updated;
    console.info(
      "[syncAccountDetailsForUser] user-account-access batch summary",
      {
        candidateAccounts: candidateAccounts.size,
        created,
        updated,
        unchanged,
        skippedDueToRejected,
      }
    );
  }

  return {
    synced: totalSynced,
    failed: totalFailed,
    skippedFresh: totalSkippedFresh,
    accounts: Array.from(allAccountsById.values()),
    rejectedConsentIds: Array.from(rejectedConsentIds),
  };
}

export async function syncAccountBalances(accounts: SyncedAccount[]) {
  let synced = 0;
  let failed = 0;
  const BATCH_SIZE = 5;

  for (let i = 0; i < accounts.length; i += BATCH_SIZE) {
    const batch = accounts.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      batch.map(async account => {
        try {
          const accountDbId = account.id;
          const balance = await accountsApi.getBalance(
            account.consentId,
            account.accountId
          );

          await prisma.account.update({
            where: { id: accountDbId },
            data: {
              availableAmount: parseFloat(
                balance?.availableAmount?.amount ?? "0"
              ),
              availableAmountCurrency:
                balance?.availableAmount?.currency ?? "BRL",
              blockedAmount: parseFloat(balance?.blockedAmount?.amount ?? "0"),
              blockedAmountCurrency: balance?.blockedAmount?.currency ?? "BRL",
              automaticallyInvestedAmount: parseFloat(
                balance?.automaticallyInvestedAmount?.amount ?? "0"
              ),
              automaticallyInvestedAmountCurrency:
                balance?.automaticallyInvestedAmount?.currency ?? "BRL",
              balanceUpdateDateTime: balance?.updateDateTime
                ? new Date(balance.updateDateTime)
                : null,
            },
          });

          return true;
        } catch (error) {
          captureSyncStepError(
            error,
            "syncAccountBalances.getBalanceOrUpdate",
            {
              accountId: account.accountId,
              userId: account.userId,
              consentId: account.consentId,
            }
          );
          logOpenFinanceError("Error fetching/updating account balance", error);
          return false;
        }
      })
    );

    for (const result of results) {
      if (result) {
        synced++;
      } else {
        failed++;
      }
    }
  }

  return { synced, failed };
}

export async function syncAccountTransactions(
  accounts: SyncedAccount[],
  opts: { freshnessDays?: number } = {}
) {
  let totalSynced = 0;
  let totalFailed = 0;
  const freshnessDays = opts.freshnessDays ?? 6;
  const nowUtcDay = startOfUtcDay(new Date());
  const modes: Record<string, "incremental" | "full" | "fallback_full"> = {};
  let observedMode: SyncMode | null = null;
  const providerNameByAccount = new Map<string, string | null>();

  if (accounts.length > 0) {
    const accountAccesses = await prisma.userAccountAccess.findMany({
      where: {
        OR: accounts.map(account => ({
          userId: account.userId,
          consentId: account.consentId,
          accountDbId: account.id,
        })),
      },
      select: {
        userId: true,
        consentId: true,
        accountId: true,
        accountDbId: true,
        account: { select: { brandName: true } },
        consent: { select: { organizationName: true } },
      },
    });

    for (const access of accountAccesses) {
      const providerName =
        access.consent.organizationName ?? access.account.brandName ?? null;
      providerNameByAccount.set(
        `${access.userId}:${access.consentId}:${access.accountDbId}`,
        providerName
      );
    }
  }

  for (const account of accounts) {
    const accountDbId = account.id;
    const fresh = isFresh(
      account.lastTransactionSync,
      freshnessDays,
      nowUtcDay
    );
    let modeUsed: "incremental" | "full" | "fallback_full" = fresh
      ? "incremental"
      : "full";
    let latestTransactionDateTimeMs = 0;
    let newTransactionsCount = 0;
    let fromBookingDateUsed: string | null = null;
    let toBookingDateUsed: string | null = null;
    let pageCountUsed = 0;
    let repeatedNextLinkUsed: string | null = null;
    let providerAliasesMerged = 0;
    try {
      const processTransactions = async (
        transactions: ApiAccountTransaction[]
      ) => {
        if (transactions.length === 0) {
          return;
        }
        const pageLatest = getLatestTransactionTimestampMs(transactions);
        latestTransactionDateTimeMs = Math.max(
          latestTransactionDateTimeMs,
          pageLatest
        );
        const transactionIds = transactions.map(t => t.transactionId);
        const providerName =
          providerNameByAccount.get(
            `${account.userId}:${account.consentId}:${accountDbId}`
          ) ?? null;
        const itauScoped = isItauAccountProvider(providerName);
        const selectExisting = {
          id: true,
          transactionId: true,
          providerDedupeKey: true,
          providerTransactionIds: true,
          completedAuthorisedPaymentType: true,
          creditDebitType: true,
          transactionName: true,
          type: true,
          amount: true,
          currency: true,
          transactionDateTime: true,
          accountId: true,
          accountDbId: true,
          partieCnpjCpf: true,
          partiePersonType: true,
          partieCompeCode: true,
          partieBranchCode: true,
          partieNumber: true,
          partieCheckDigit: true,
        } as const;
        const existingRowsByTransactionId = new Map<
          string,
          ExistingAccountTransactionForDedupe
        >();
        let existingAliasCandidates: ExistingAccountTransactionForDedupe[] = [];
        const upsertAliasCandidate = (
          row: ExistingAccountTransactionForDedupe
        ) => {
          const index = existingAliasCandidates.findIndex(
            candidate => candidate.id === row.id
          );
          if (index >= 0) {
            existingAliasCandidates[index] = row;
          } else {
            existingAliasCandidates.push(row);
          }
        };
        const mergeExistingTransaction = async ({
          existing,
          apiTransaction,
          data,
          isAlias,
          providerDedupeKey,
        }: {
          existing: ExistingAccountTransactionForDedupe;
          apiTransaction: ApiAccountTransaction;
          data: Omit<
            ExistingAccountTransactionForDedupe,
            | "id"
            | "transactionId"
            | "providerDedupeKey"
            | "providerTransactionIds"
          >;
          isAlias: boolean;
          providerDedupeKey: string | null;
        }) => {
          const providerTransactionIds = isAlias
            ? mergeAccountProviderTransactionIds(
                existing.providerTransactionIds.length > 0
                  ? existing.providerTransactionIds
                  : [existing.transactionId],
                apiTransaction.transactionId
              )
            : existing.providerTransactionIds.length > 0
              ? existing.providerTransactionIds
              : [apiTransaction.transactionId];
          const mergedData = isAlias
            ? preferItauAccountAliasData(
                {
                  accountId: existing.accountId,
                  accountDbId: existing.accountDbId,
                  completedAuthorisedPaymentType:
                    existing.completedAuthorisedPaymentType,
                  creditDebitType: existing.creditDebitType,
                  transactionName: existing.transactionName,
                  type: existing.type,
                  amount: existing.amount,
                  currency: existing.currency,
                  transactionDateTime: existing.transactionDateTime,
                  partieCnpjCpf: existing.partieCnpjCpf,
                  partiePersonType: existing.partiePersonType,
                  partieCompeCode: existing.partieCompeCode,
                  partieBranchCode: existing.partieBranchCode,
                  partieNumber: existing.partieNumber,
                  partieCheckDigit: existing.partieCheckDigit,
                },
                data
              )
            : data;

          await prisma.transaction.update({
            where: { id: existing.id },
            data: {
              ...mergedData,
              ...(providerDedupeKey ? { providerDedupeKey } : {}),
              providerTransactionIds,
            },
          });

          const mergedRow: ExistingAccountTransactionForDedupe = {
            ...existing,
            ...mergedData,
            providerDedupeKey,
            providerTransactionIds,
          };
          existingRowsByTransactionId.set(existing.transactionId, mergedRow);
          if (itauScoped) {
            upsertAliasCandidate(mergedRow);
          }
          if (isAlias) {
            providerAliasesMerged++;
          }
        };
        if (transactionIds.length > 0) {
          const existing = await prisma.transaction.findMany({
            where: {
              accountDbId,
              transactionId: { in: transactionIds },
            },
            select: selectExisting,
          });
          for (const row of existing) {
            existingRowsByTransactionId.set(row.transactionId, row);
          }
          if (itauScoped) {
            const { minMs, maxMs } = transactions.reduce(
              (range, tx) => {
                const timestamp = new Date(tx.transactionDateTime).getTime();
                return {
                  minMs: Math.min(range.minMs, timestamp),
                  maxMs: Math.max(range.maxMs, timestamp),
                };
              },
              {
                minMs: Number.POSITIVE_INFINITY,
                maxMs: Number.NEGATIVE_INFINITY,
              }
            );
            const minDate = new Date(minMs - 48 * 60 * 60 * 1000);
            const maxDate = new Date(maxMs + 48 * 60 * 60 * 1000);
            existingAliasCandidates = await prisma.transaction.findMany({
              where: {
                accountDbId,
                transactionId: { notIn: transactionIds },
                transactionDateTime: { gte: minDate, lte: maxDate },
                completedAuthorisedPaymentType: {
                  in: ["TRANSACAO_PROCESSANDO", "TRANSACAO_EFETIVADA"],
                },
              },
              select: selectExisting,
            });
          }
          newTransactionsCount += transactionIds.filter(
            id => !existingRowsByTransactionId.has(id)
          ).length;
        }

        for (const apiTransaction of transactions) {
          const data = {
            accountId: account.accountId,
            accountDbId,
            completedAuthorisedPaymentType:
              apiTransaction.completedAuthorisedPaymentType,
            creditDebitType: apiTransaction.creditDebitType,
            transactionName: apiTransaction.transactionName,
            type: apiTransaction.type,
            amount: parseFloat(apiTransaction.transactionAmount.amount),
            currency: apiTransaction.transactionAmount.currency,
            transactionDateTime: new Date(apiTransaction.transactionDateTime),
            partieCnpjCpf: apiTransaction.partieCnpjCpf || null,
            partiePersonType: (apiTransaction.partiePersonType ??
              null) as TransactionPersonType | null,
            partieCompeCode: apiTransaction.partieCompeCode || null,
            partieBranchCode: apiTransaction.partieBranchCode || null,
            partieNumber: apiTransaction.partieNumber || null,
            partieCheckDigit: apiTransaction.partieCheckDigit || null,
          };

          const existing =
            existingRowsByTransactionId.get(apiTransaction.transactionId) ??
            existingAliasCandidates.find(candidate =>
              shouldMergeItauAccountAlias({
                providerName,
                existing: candidate,
                incoming: data,
              })
            );

          if (existing) {
            const isAlias =
              existing.transactionId !== apiTransaction.transactionId;
            const providerDedupeKey = isAlias
              ? buildItauAccountProviderDedupeKey(
                  data,
                  existing.transactionDateTime < data.transactionDateTime
                    ? existing.transactionDateTime
                    : data.transactionDateTime
                )
              : existing.providerDedupeKey;

            await mergeExistingTransaction({
              existing,
              apiTransaction,
              data,
              isAlias,
              providerDedupeKey,
            });
          } else {
            const providerDedupeKey =
              itauScoped &&
              isItauProcessingAliasCandidate(
                data.completedAuthorisedPaymentType
              )
                ? buildItauAccountProviderDedupeKey(
                    data,
                    data.transactionDateTime
                  )
                : null;
            try {
              const created = await prisma.transaction.create({
                data: {
                  transactionId: apiTransaction.transactionId,
                  ...data,
                  ...(providerDedupeKey ? { providerDedupeKey } : {}),
                  providerTransactionIds: [apiTransaction.transactionId],
                },
                select: selectExisting,
              });
              existingRowsByTransactionId.set(created.transactionId, created);
              if (itauScoped) {
                existingAliasCandidates.push(created);
              }
            } catch (error) {
              if (isUniqueConstraintError(error)) {
                captureSyncStepError(
                  error,
                  "syncAccountTransactions.providerDedupe",
                  {
                    bank: itauScoped ? "itau" : "other",
                    stage: "account_transaction_dedupe",
                    transactionCount: transactions.length,
                  },
                  "warning"
                );
                const racedByTransactionId =
                  await prisma.transaction.findUnique({
                    where: {
                      accountDbId_transactionId: {
                        accountDbId,
                        transactionId: apiTransaction.transactionId,
                      },
                    },
                    select: selectExisting,
                  });
                if (racedByTransactionId) {
                  await mergeExistingTransaction({
                    existing: racedByTransactionId,
                    apiTransaction,
                    data,
                    isAlias: false,
                    providerDedupeKey: racedByTransactionId.providerDedupeKey,
                  });
                  totalSynced++;
                  continue;
                }
                if (providerDedupeKey) {
                  const racedRow = await prisma.transaction.findUnique({
                    where: {
                      accountDbId_providerDedupeKey: {
                        accountDbId,
                        providerDedupeKey,
                      },
                    },
                    select: selectExisting,
                  });
                  if (
                    racedRow &&
                    shouldMergeItauAccountAlias({
                      providerName,
                      existing: racedRow,
                      incoming: data,
                    })
                  ) {
                    await mergeExistingTransaction({
                      existing: racedRow,
                      apiTransaction,
                      data,
                      isAlias: true,
                      providerDedupeKey,
                    });
                    totalSynced++;
                    continue;
                  }
                }
              }
              throw error;
            }
          }

          totalSynced++;
        }
      };

      if (fresh) {
        try {
          const response = await accountsApi.getTransactionsCurrent(
            account.consentId,
            account.accountId
          );
          const currentTransactions = response.data ?? [];
          if (currentTransactions.length === 0) {
            console.info(
              "transactions-current returned empty; skipping full sync"
            );
          } else {
            await processTransactions(currentTransactions);
          }
        } catch (error) {
          console.warn(
            "transactions-current failed; falling back to full sync",
            error
          );
          modeUsed = "fallback_full";
        }
      }

      if (!fresh || modeUsed === "fallback_full") {
        const fromDate =
          account.lastTransactionUpdate || subMonths(new Date(), 12);
        const toDate = new Date();
        const fromBookingDate = format(fromDate, "yyyy-MM-dd");
        const toBookingDate = format(toDate, "yyyy-MM-dd");
        fromBookingDateUsed = fromBookingDate;
        toBookingDateUsed = toBookingDate;

        let nextLink: string | undefined = undefined;
        let hasMore = true;
        let pageCount = 0;
        const visitedNextLinks = new Set<string>();

        while (hasMore) {
          if (pageCount >= MAX_TRANSACTION_PAGES) {
            throw new Error(
              `Account transactions pagination exceeded ${MAX_TRANSACTION_PAGES} pages`
            );
          }
          pageCount++;
          const searchParams = !nextLink
            ? new URLSearchParams({ fromBookingDate, toBookingDate })
            : undefined;

          const response = await accountsApi.getAllTransactions(
            account.consentId,
            account.accountId,
            searchParams,
            nextLink
          );

          await processTransactions(response.data ?? []);
          const responseNextLink = response.links?.next;
          if (responseNextLink && visitedNextLinks.has(responseNextLink)) {
            pageCountUsed = pageCount;
            repeatedNextLinkUsed =
              sanitizeNextLinkForTelemetry(responseNextLink);
            throw new Error("Cyclic account transactions pagination detected");
          }
          if (responseNextLink) {
            visitedNextLinks.add(responseNextLink);
          }
          nextLink = responseNextLink;
          hasMore = !!nextLink;
        }
        pageCountUsed = pageCount;
        if (modeUsed === "incremental") {
          modeUsed = "full";
        }
      }

      const shouldAdvanceLastTransactionUpdate = shouldAdvanceCursor(
        latestTransactionDateTimeMs,
        account.lastTransactionUpdate
      );

      await prisma.account.update({
        where: { id: accountDbId },
        data: {
          lastTransactionSync: new Date(),
          ...(newTransactionsCount > 0 &&
          shouldAdvanceLastTransactionUpdate &&
          latestTransactionDateTimeMs
            ? { lastTransactionUpdate: new Date(latestTransactionDateTimeMs) }
            : {}),
        },
      });

      if (providerAliasesMerged > 0) {
        console.info(
          JSON.stringify({
            event: "account_transaction_provider_dedupe",
            bank: "itau",
            providerAliasesMerged,
          })
        );
      }

      modes[account.accountId] = modeUsed;
      if (!observedMode || modeUsed.includes("full")) {
        observedMode = modeUsed.includes("full")
          ? SyncMode.FULL
          : SyncMode.INCREMENTAL;
      }
    } catch (error) {
      captureSyncStepError(error, "syncAccountTransactions.account", {
        accountId: account.accountId,
        userId: account.userId,
        consentId: account.consentId,
        syncMode: modeUsed,
        fromBookingDate: fromBookingDateUsed,
        toBookingDate: toBookingDateUsed,
        pageCount: pageCountUsed,
        repeatedNextLink: repeatedNextLinkUsed,
        newTransactionsCount,
        latestTransactionTimestampMs: latestTransactionDateTimeMs,
      });
      console.debug("Error syncing account transactions", error);
      totalFailed++;
    }
  }

  return {
    synced: totalSynced,
    failed: totalFailed,
    modes,
    observedMode: observedMode ?? SyncMode.INCREMENTAL,
  };
}

export async function syncCreditCardDetailsForUser(
  approvedConsents: ConsentWithPermissions[],
  userId: string,
  resourceInventoryByConsent?: Map<string, ResourceInventoryEntry[]>
): Promise<SyncCreditCardDetailsResult> {
  let totalSynced = 0;
  let totalFailed = 0;
  let totalSkippedFresh = 0;
  const creditCards: SyncedCreditCard[] = [];
  const now = new Date();
  const nowUtcDay = startOfUtcDay(now);
  const rejectedConsentIds = new Set<string>();
  const existingCreditCards = await prisma.creditCard.findMany({
    where: { userId },
    select: {
      id: true,
      creditCardAccountId: true,
      consentId: true,
      detailsSyncedAt: true,
      lastTransactionUpdate: true,
      lastTransactionSync: true,
      userId: true,
    },
  });
  const existingCreditCardById = new Map(
    existingCreditCards.map(card => [card.creditCardAccountId, card] as const)
  );

  const creditCardConsents = approvedConsents.filter(consent =>
    hasRequiredPermissions(consent, CREDIT_CARD_PERMISSIONS_REQUIRED)
  );

  for (const consent of creditCardConsents) {
    const consentResources =
      resourceInventoryByConsent?.get(consent.consentId) ??
      (await prisma.resource.findMany({
        where: { consentId: consent.consentId },
        select: {
          consentId: true,
          resourceId: true,
          type: true,
          status: true,
        },
      }));
    const cardResources = getAvailableResourcesByType(
      consentResources,
      ResourceType.CREDIT_CARD_ACCOUNT
    );

    for (let i = 0; i < cardResources.length; i += DETAIL_FETCH_BATCH_SIZE) {
      if (rejectedConsentIds.has(consent.consentId)) {
        break;
      }
      const batch = cardResources.slice(i, i + DETAIL_FETCH_BATCH_SIZE);
      const results = await Promise.all(
        batch.map(async resource => {
          if (rejectedConsentIds.has(consent.consentId)) {
            return { ok: false as const, skippedDueToRejected: true as const };
          }

          const existingCreditCard = existingCreditCardById.get(
            resource.resourceId
          );
          const shouldRefreshDetails =
            shouldRefreshResourceDetails(
              existingCreditCard,
              DETAILS_FRESHNESS_DAYS,
              nowUtcDay
            ) || existingCreditCard?.consentId !== consent.consentId;

          if (!shouldRefreshDetails) {
            return {
              ok: true as const,
              card: existingCreditCard,
              skippedFresh: true as const,
            };
          }

          try {
            if (rejectedConsentIds.has(consent.consentId)) {
              return {
                ok: false as const,
                skippedDueToRejected: true as const,
              };
            }
            const cardDetails = await creditCardsApi.getCreditCardById(
              consent.consentId,
              resource.resourceId
            );
            if (rejectedConsentIds.has(consent.consentId)) {
              return {
                ok: false as const,
                skippedDueToRejected: true as const,
              };
            }
            assertCompleteCreditCardDetails(cardDetails, resource.resourceId);
            const cardData = buildCreditCardDetailsSyncData(cardDetails);

            if (rejectedConsentIds.has(consent.consentId)) {
              return {
                ok: false as const,
                skippedDueToRejected: true as const,
              };
            }
            const card = await prisma.creditCard.upsert({
              where: {
                userId_creditCardAccountId: {
                  userId,
                  creditCardAccountId: resource.resourceId,
                },
              },
              create: {
                creditCardAccountId: resource.resourceId,
                consentId: consent.consentId,
                userId,
                brandName: null,
                companyCnpj: null,
                ...cardData,
                detailsSyncedAt: now,
                lastTransactionUpdate: null,
                lastTransactionSync: null,
              },
              update: {
                consentId: consent.consentId,
                ...cardData,
                detailsSyncedAt: now,
              },
            });

            if (rejectedConsentIds.has(consent.consentId)) {
              return {
                ok: false as const,
                skippedDueToRejected: true as const,
              };
            }
            const paymentMethods = cardDetails.paymentMethod ?? [];
            await syncPaymentMethodsForCard(card.id, paymentMethods);

            return {
              ok: true as const,
              card,
              skippedFresh: false as const,
            };
          } catch (error) {
            captureSyncStepError(
              error,
              "syncCreditCardDetailsForUser.resource",
              {
                userId,
                consentId: consent.consentId,
                resourceId: resource.resourceId,
              }
            );
            await handlePotentiallyUnhealthyConsent(
              consent,
              error,
              "credit card fetch",
              rejectedConsentIds
            );
            console.debug(
              `Error syncing credit card ${resource.resourceId}:`,
              error
            );
            return { ok: false as const };
          }
        })
      );

      for (const result of results) {
        if (!result.ok) {
          if (result.skippedDueToRejected) {
            continue;
          }
          totalFailed++;
          continue;
        }

        if (result.skippedFresh) {
          totalSkippedFresh++;
        } else {
          totalSynced++;
        }

        const card = result.card;
        if (!card) {
          totalFailed++;
          continue;
        }

        creditCards.push({
          id: card.id,
          creditCardAccountId: card.creditCardAccountId,
          consentId: card.consentId,
          lastTransactionUpdate: card.lastTransactionUpdate,
          lastTransactionSync: card.lastTransactionSync,
          userId: card.userId,
          billIds: [],
        });
      }
    }
  }

  return {
    synced: totalSynced,
    failed: totalFailed,
    skippedFresh: totalSkippedFresh,
    creditCards,
    rejectedConsentIds: Array.from(rejectedConsentIds),
  };
}

export async function syncCreditCardBills(creditCards: SyncedCreditCard[]) {
  let synced = 0;
  let failed = 0;
  const newBillIdsByCard = new Map<string, string[]>();

  for (const card of creditCards) {
    try {
      const existingBills = await prisma.creditCardBill.findMany({
        where: { creditCardId: card.id },
        select: { billId: true },
      });
      const existingBillIds = new Set(existingBills.map(bill => bill.billId));

      const billsResp = await creditCardsApi.getBills(
        card.consentId,
        card.creditCardAccountId,
        { retryTransientFailures: true }
      );

      for (const bill of billsResp) {
        try {
          await prisma.creditCardBill.upsert({
            where: {
              creditCardId_billId: {
                creditCardId: card.id,
                billId: bill.billId,
              },
            },
            create: {
              billId: bill.billId,
              creditCardId: card.id,
              creditCardAccountId: card.creditCardAccountId,
              dueDate: new Date(bill.dueDate),
              billTotalAmount: parseFloat(bill.billTotalAmount.amount),
              billTotalAmountCurrency: bill.billTotalAmount.currency,
              billMinimumAmount: parseFloat(bill.billMinimumAmount.amount),
              billMinimumAmountCurrency: bill.billMinimumAmount.currency,
              isInstalment: bill.isInstalment,
            },
            update: {
              dueDate: new Date(bill.dueDate),
              billTotalAmount: parseFloat(bill.billTotalAmount.amount),
              billTotalAmountCurrency: bill.billTotalAmount.currency,
              billMinimumAmount: parseFloat(bill.billMinimumAmount.amount),
              billMinimumAmountCurrency: bill.billMinimumAmount.currency,
              isInstalment: bill.isInstalment,
            },
          });

          if (!existingBillIds.has(bill.billId)) {
            const current = newBillIdsByCard.get(card.id) ?? [];
            if (!current.includes(bill.billId)) {
              current.push(bill.billId);
              newBillIdsByCard.set(card.id, current);
            }
            existingBillIds.add(bill.billId);
          }

          synced++;
        } catch (error) {
          captureSyncStepError(error, "syncCreditCardBills.upsert", {
            creditCardAccountId: card.creditCardAccountId,
            userId: card.userId,
            billId: bill.billId,
          });
          console.debug("Error saving credit card bill", error);
          failed++;
        }
      }
    } catch (error) {
      captureSyncStepError(error, "syncCreditCardBills.fetch", {
        creditCardAccountId: card.creditCardAccountId,
        userId: card.userId,
      });
      console.debug("Error fetching credit card bills", error);
      failed++;
    }
  }

  return { synced, failed, newBillIdsByCard };
}

export async function reconcileCreditCardBillTransactions(
  creditCards: SyncedCreditCard[],
  newBillIdsByCard: Map<string, string[]>
) {
  let reconciledBillIds = 0;
  let reconciledBillPlaceholders = 0;
  const dueDateCutoffUtcDay = getBillDueDateWindowCutoffUtcDay();

  for (const card of creditCards) {
    const queuedBillIds = newBillIdsByCard.get(card.id) ?? [];
    if (queuedBillIds.length === 0) {
      continue;
    }

    const persistedBills = await prisma.creditCardBill.findMany({
      where: {
        creditCardId: card.id,
        billId: { in: queuedBillIds },
      },
      select: { id: true, billId: true, dueDate: true },
    });
    const creditCardBillIdByExternalBillId = new Map(
      persistedBills.map(bill => [bill.billId, bill.id])
    );
    const { billIdsWithinWindow, skippedOutOfWindowBills } =
      filterBillIdsWithinDueDateWindow(
        queuedBillIds,
        persistedBills,
        dueDateCutoffUtcDay
      );

    if (skippedOutOfWindowBills > 0) {
      console.info(
        "Skipping bill-transactions reconciliation for out-of-window bills",
        {
          reason: "due_date_outside_reconciliation_window",
          skippedBillsCount: skippedOutOfWindowBills,
          cutoffDate: dueDateCutoffUtcDay.toISOString().slice(0, 10),
          windowDays: BILL_RECONCILIATION_DUE_DATE_WINDOW_DAYS,
        }
      );
    }

    const billIds = Array.from(new Set(billIdsWithinWindow));
    if (billIds.length === 0) {
      continue;
    }

    const candidates: BillIdCandidate[] = [];

    for (const billId of billIds) {
      try {
        const transactions = await creditCardsApi.getBillTransactions(
          card.consentId,
          card.creditCardAccountId,
          billId
        );
        for (const transaction of transactions) {
          if (!transaction.billId) {
            continue;
          }
          candidates.push({
            transactionId: transaction.transactionId,
            billId: transaction.billId,
          });
        }
      } catch (error) {
        if (isExpectedBillTransactionsQueryLimitError(error)) {
          logExpectedBillTransactionsQueryLimit(
            "reconcileCreditCardBillTransactions.fetchBillTransactions",
            error
          );
          continue;
        }

        captureSyncStepError(
          error,
          "reconcileCreditCardBillTransactions.fetchBillTransactions",
          {
            creditCardAccountId: card.creditCardAccountId,
            userId: card.userId,
            billId,
          }
        );
        console.warn("Error fetching bill transactions for card", error);
      }
    }

    if (candidates.length === 0) {
      continue;
    }

    const result = await reconcileCreditCardBillIds(
      {
        id: card.id,
        creditCardAccountId: card.creditCardAccountId,
        userId: card.userId,
        billIds,
      },
      candidates,
      { creditCardBillIdByExternalBillId }
    );
    reconciledBillIds += result.billIdUpdated;
    reconciledBillPlaceholders += result.billIdPlaceholderUpdated;
  }

  if (reconciledBillIds > 0 || reconciledBillPlaceholders > 0) {
    logBillIdReconciliation({
      event: "billId_reconciliation",
      source: "new_bills",
      reconciledBillIds,
      reconciledBillPlaceholders,
    });
  }

  return { reconciledBillIds, reconciledBillPlaceholders };
}

export async function syncCreditCardLimits(
  creditCards: SyncedCreditCard[],
  approvedConsents: ConsentWithPermissions[] = []
) {
  let synced = 0;
  let failed = 0;
  const BATCH_SIZE = 4;
  const LIMIT_BATCH_SIZE = 25;

  const limitsConsents = approvedConsents.filter(consent =>
    hasRequiredPermissions(consent, CREDIT_CARD_LIMITS_PERMISSIONS_REQUIRED)
  );
  const allowedConsentIds = new Set(limitsConsents.map(c => c.consentId));

  if (allowedConsentIds.size === 0) {
    return { synced, failed };
  }

  const cardsToSync = creditCards.filter(card =>
    allowedConsentIds.has(card.consentId)
  );

  for (let i = 0; i < cardsToSync.length; i += BATCH_SIZE) {
    const batch = cardsToSync.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      batch.map(async card => {
        try {
          const apiLimits = await creditCardsApi.getLimits(
            card.consentId,
            card.creditCardAccountId
          );

          for (let j = 0; j < apiLimits.length; j += LIMIT_BATCH_SIZE) {
            const limitsBatch = apiLimits.slice(j, j + LIMIT_BATCH_SIZE);
            const operations = limitsBatch.map(apiLimit => {
              const data = {
                creditLineLimitType: apiLimit.creditLineLimitType,
                consolidationType: apiLimit.consolidationType,
                identificationNumber: apiLimit.identificationNumber,
                lineName: apiLimit.lineName ?? "NAO_INFORMADO",
                lineNameAdditionalInfo: apiLimit.lineNameAdditionalInfo,
                isLimitFlexible: apiLimit.isLimitFlexible,
                limitAmount: parseFloat(apiLimit.limitAmount.amount),
                limitAmountCurrency: apiLimit.limitAmount.currency,
                limitAmountReason: apiLimit.limitAmount.limitAmountReason,
                usedAmount: parseFloat(apiLimit.usedAmount.amount),
                usedAmountCurrency: apiLimit.usedAmount.currency,
                availableAmount: parseFloat(apiLimit.availableAmount.amount),
                availableAmountCurrency: apiLimit.availableAmount.currency,
                customizedLimitAmount: apiLimit.customizedLimitAmount
                  ? parseFloat(apiLimit.customizedLimitAmount.amount)
                  : undefined,
                customizedLimitAmountCurrency:
                  apiLimit.customizedLimitAmount?.currency || undefined,
              };

              return prisma.creditCardLimits.upsert({
                where: {
                  creditCardId_identificationNumber: {
                    creditCardId: card.id,
                    identificationNumber: apiLimit.identificationNumber,
                  },
                },
                create: {
                  creditCardId: card.id,
                  creditCardAccountId: card.creditCardAccountId,
                  ...data,
                },
                update: data,
              });
            });

            try {
              await prisma.$transaction(operations);
              synced += limitsBatch.length;
            } catch (error) {
              captureSyncStepError(error, "syncCreditCardLimits.persistBatch", {
                creditCardAccountId: card.creditCardAccountId,
                userId: card.userId,
                batchSize: limitsBatch.length,
              });
              console.debug("Error saving credit card limits batch", error);
              failed += limitsBatch.length;
            }
          }

          return true;
        } catch (error) {
          captureSyncStepError(error, "syncCreditCardLimits.fetch", {
            creditCardAccountId: card.creditCardAccountId,
            userId: card.userId,
            consentId: card.consentId,
          });
          logOpenFinanceError("Error fetching credit card limits", error);
          return false;
        }
      })
    );

    for (const result of results) {
      if (!result) {
        failed++;
      }
    }
  }

  return { synced, failed };
}

function getBillIdsWithinTransactionQueryWindow(
  card: SyncedCreditCard,
  persistedBills: PersistedBillDueDate[]
) {
  if (card.billIds.length === 0) {
    return [];
  }

  const dueDateCutoffUtcDay = getBillDueDateWindowCutoffUtcDay();
  const { billIdsWithinWindow, skippedOutOfWindowBills } =
    filterBillIdsWithinDueDateWindow(
      card.billIds,
      persistedBills,
      dueDateCutoffUtcDay
    );

  if (skippedOutOfWindowBills > 0) {
    console.info("Skipping bill-transactions fetch for out-of-window bills", {
      reason: "due_date_outside_transaction_query_window",
      skippedBillsCount: skippedOutOfWindowBills,
      cutoffDate: dueDateCutoffUtcDay.toISOString().slice(0, 10),
      windowDays: BILL_RECONCILIATION_DUE_DATE_WINDOW_DAYS,
    });
  }

  return billIdsWithinWindow;
}

async function fetchBillTransactions(
  card: SyncedCreditCard,
  persistedBills: PersistedBillDueDate[]
) {
  const billTransactions: ApiCreditCardTransaction[] = [];
  const billIds = getBillIdsWithinTransactionQueryWindow(card, persistedBills);
  for (const billId of billIds) {
    try {
      const txs = await creditCardsApi.getBillTransactions(
        card.consentId,
        card.creditCardAccountId,
        billId
      );
      billTransactions.push(...txs);
    } catch (error) {
      if (isExpectedBillTransactionsQueryLimitError(error)) {
        logExpectedBillTransactionsQueryLimit(
          "fetchBillTransactions.fetch",
          error
        );
        continue;
      }

      captureSyncStepError(error, "fetchBillTransactions.fetch", {
        creditCardAccountId: card.creditCardAccountId,
        userId: card.userId,
        consentId: card.consentId,
        billId,
      });
      console.warn("Error fetching bill transactions for card", error);
    }
  }
  return billTransactions;
}

export async function syncCreditCardTransactions(
  creditCards: SyncedCreditCard[],
  opts: { freshnessDays?: number } = {}
) {
  let synced = 0;
  let failed = 0;
  const freshnessDays = opts.freshnessDays ?? 6;
  const nowUtcDay = startOfUtcDay(new Date());
  const modes: Record<string, string> = {};
  const fallbacks: Record<string, string> = {};
  let observedMode: SyncMode | null = null;

  type PersistedBillRow = {
    creditCardId: string;
    creditCardAccountId: string;
    id: string;
    billId: string;
    dueDate: Date;
  };

  const persistedBillRowsByCard = new Map<string, PersistedBillRow[]>();
  const persistedBillsByCard = new Map<string, PersistedBillDueDate[]>();
  const providerNameByCard = new Map<string, string | null>();
  if (creditCards.length > 0) {
    const creditCardIds = creditCards.map(card => card.id);
    const [billRows, providerRows] = await Promise.all([
      prisma.creditCardBill.findMany({
        where: {
          creditCardId: {
            in: creditCardIds,
          },
        },
        select: {
          creditCardId: true,
          creditCardAccountId: true,
          id: true,
          billId: true,
          dueDate: true,
        },
      }),
      prisma.creditCard.findMany({
        where: {
          id: {
            in: creditCardIds,
          },
        },
        select: {
          id: true,
          brandName: true,
          consent: {
            select: {
              organizationName: true,
            },
          },
        },
      }),
    ]);
    for (const row of providerRows) {
      providerNameByCard.set(
        row.id,
        row.consent.organizationName ?? row.brandName ?? null
      );
    }

    const billIdsByCard = new Map<string, string[]>();
    for (const bill of billRows) {
      const ownerCardId = bill.creditCardId;

      const existing = billIdsByCard.get(ownerCardId) ?? [];
      existing.push(bill.billId);
      billIdsByCard.set(ownerCardId, existing);

      const existingRows = persistedBillRowsByCard.get(ownerCardId) ?? [];
      existingRows.push(bill);
      persistedBillRowsByCard.set(ownerCardId, existingRows);

      const existingBills = persistedBillsByCard.get(ownerCardId) ?? [];
      existingBills.push({ billId: bill.billId, dueDate: bill.dueDate });
      persistedBillsByCard.set(ownerCardId, existingBills);
    }
    for (const card of creditCards) {
      card.billIds = Array.from(
        new Set([...card.billIds, ...(billIdsByCard.get(card.id) ?? [])])
      );
    }
  }

  for (const card of creditCards) {
    const persistedBillRowsForCard = persistedBillRowsByCard.get(card.id) ?? [];
    const creditCardBillIdByExternalBillId = new Map(
      persistedBillRowsForCard.map(bill => [bill.billId, bill.id])
    );

    let pageCountUsed = 0;
    let repeatedNextLinkUsed: string | null = null;
    try {
      const fresh = isFresh(card.lastTransactionSync, freshnessDays, nowUtcDay);
      // Force a full sync when the card's calendar age (days since
      // lastTransactionUpdate) reaches 2× freshnessDays (≈12 days default).
      // Cards with a calendar age of 1–(freshnessDays-1) days are expected to
      // be low-activity and do not warrant a costly historical call; we only
      // promote to full when the incremental window clearly cannot bridge the gap.
      // Both reference dates are normalised to UTC midnight so the comparison is
      // insensitive to the time-of-day at which the transaction was recorded.
      // >= (not >) includes the boundary day: once the offset equals freshnessDays
      // the incremental window is exhausted and a full sync is required.
      const hasGap =
        fresh &&
        card.lastTransactionUpdate !== null &&
        differenceInDays(
          subDays(nowUtcDay, freshnessDays),
          startOfUtcDay(card.lastTransactionUpdate)
        ) >= freshnessDays;
      const effectiveFresh = fresh && !hasGap;
      let modeUsed: string = effectiveFresh ? "incremental" : "full";
      let latestTransactionDateTimeMs = 0;
      let receivedTransactionsCount = 0;
      let newTransactionsCount = 0;
      let reconciledBillIds = 0;
      let reconciledBillPlaceholders = 0;
      let providerDedupeKeysGenerated = 0;
      let providerAliasesMerged = 0;
      let billFieldsEnriched = 0;

      const collectedTransactions: ApiCreditCardTransaction[] = [];
      const providerName = providerNameByCard.get(card.id);
      const existingRowsByTransactionId = new Map<
        string,
        ExistingCreditCardTransactionForDedupe
      >();
      const existingRowsByProviderKey = new Map<
        string,
        ExistingCreditCardTransactionForDedupe
      >();
      const rememberExistingRows = (
        rows: ExistingCreditCardTransactionForDedupe[]
      ) => {
        for (const row of rows) {
          existingRowsByTransactionId.set(row.transactionId, row);
          if (row.providerDedupeKey) {
            existingRowsByProviderKey.set(row.providerDedupeKey, row);
          }
        }
      };

      const prefetchExistingTransactions = async (
        transactions: ApiCreditCardTransaction[]
      ) => {
        const transactionIds = new Set<string>();
        const providerDedupeKeys = new Set<string>();

        for (const transaction of transactions) {
          if (!transaction.amount || transaction.amount.amount === undefined) {
            continue;
          }

          transactionIds.add(transaction.transactionId);
          providerDedupeKeys.add(
            buildCreditCardProviderDedupeKey({
              transactionId: transaction.transactionId,
              providerName,
            })
          );
        }

        if (transactionIds.size === 0 && providerDedupeKeys.size === 0) {
          return;
        }

        const lookupExistingRowsBy = async (
          field: "transactionId" | "providerDedupeKey",
          values: string[]
        ) => {
          for (
            let index = 0;
            index < values.length;
            index += CREDIT_CARD_TRANSACTION_LOOKUP_CHUNK_SIZE
          ) {
            const chunk = values.slice(
              index,
              index + CREDIT_CARD_TRANSACTION_LOOKUP_CHUNK_SIZE
            );
            const rows = await prisma.creditCardTransaction.findMany({
              where:
                field === "transactionId"
                  ? {
                      creditCardId: card.id,
                      transactionId: { in: chunk },
                    }
                  : {
                      creditCardId: card.id,
                      providerDedupeKey: { in: chunk },
                    },
              select: CREDIT_CARD_TRANSACTION_DEDUPE_SELECT,
            });
            rememberExistingRows(rows);
          }
        };

        await lookupExistingRowsBy("transactionId", Array.from(transactionIds));
        await lookupExistingRowsBy(
          "providerDedupeKey",
          Array.from(providerDedupeKeys)
        );
      };

      const mergeExistingTransaction = async (
        existing: ExistingCreditCardTransactionForDedupe,
        apiTransaction: ApiCreditCardTransaction,
        providerDedupeKey: string,
        updateData: Record<string, unknown>,
        billIdExists: boolean
      ) => {
        const mergedProviderTransactionIds = mergeProviderTransactionIds(
          existing.providerTransactionIds.length > 0
            ? existing.providerTransactionIds
            : [existing.transactionId],
          apiTransaction.transactionId
        );
        const mergedAlias =
          !existing.providerTransactionIds.includes(
            apiTransaction.transactionId
          ) && existing.transactionId !== apiTransaction.transactionId;
        const enrichedBillFields =
          billIdExists && (!existing.billId || !existing.creditCardBillId);
        const providerTransactionIdsChanged =
          mergedProviderTransactionIds.length !==
            existing.providerTransactionIds.length ||
          mergedProviderTransactionIds.some(
            (id, index) => id !== existing.providerTransactionIds[index]
          );

        await prisma.creditCardTransaction.update({
          where: { id: existing.id },
          data: {
            ...updateData,
            ...(providerTransactionIdsChanged
              ? { providerTransactionIds: mergedProviderTransactionIds }
              : {}),
          },
        });

        const mergedRow = {
          ...existing,
          providerDedupeKey,
          providerTransactionIds: mergedProviderTransactionIds,
          billId:
            typeof updateData.billId === "string"
              ? updateData.billId
              : existing.billId,
          creditCardBillId:
            typeof updateData.creditCardBillId === "string"
              ? updateData.creditCardBillId
              : existing.creditCardBillId,
        };
        existingRowsByTransactionId.set(existing.transactionId, mergedRow);
        if (providerDedupeKey) {
          existingRowsByProviderKey.set(providerDedupeKey, mergedRow);
        }

        if (mergedAlias) providerAliasesMerged++;
        if (enrichedBillFields) billFieldsEnriched++;
      };

      const persistTransactionBatch = async (
        transactions: ApiCreditCardTransaction[]
      ) => {
        if (transactions.length === 0) {
          return;
        }

        await prefetchExistingTransactions(transactions);

        for (const apiTransaction of transactions) {
          if (
            !apiTransaction.amount ||
            apiTransaction.amount.amount === undefined
          ) {
            console.warn(
              "Skipping credit card transaction with missing amount"
            );
            continue;
          }

          latestTransactionDateTimeMs = Math.max(
            latestTransactionDateTimeMs,
            getCreditCardTransactionTimestampMs(apiTransaction)
          );

          const providerDedupeKey = buildCreditCardProviderDedupeKey({
            transactionId: apiTransaction.transactionId,
            providerName,
          });
          providerDedupeKeysGenerated++;

          const creditCardBillId = apiTransaction.billId
            ? creditCardBillIdByExternalBillId.get(apiTransaction.billId)
            : undefined;
          const billIdExists = !!creditCardBillId;
          const baseData = {
            identificationNumber: apiTransaction.identificationNumber,
            transactionName: apiTransaction.transactionName,
            amount: parseFloat(apiTransaction.amount.amount),
            currency: apiTransaction.amount.currency,
            brazilianAmount: parseFloat(
              apiTransaction.brazilianAmount?.amount ??
                apiTransaction.amount.amount
            ),
            brazilianAmountCurrency:
              apiTransaction.brazilianAmount?.currency ??
              apiTransaction.amount.currency,
            transactionDateTime: new Date(apiTransaction.transactionDateTime),
            creditDebitType:
              apiTransaction.creditDebitType as CreditCardTransactionCreditDebitType,
            feeType:
              apiTransaction.feeType as CreditCardTransactionFeeType | null,
            otherCreditsType:
              apiTransaction.otherCreditsType as CreditCardTransactionOtherCreditsType | null,
            paymentType:
              apiTransaction.paymentType as CreditCardTransactionPaymentType | null,
            transactionType: apiTransaction.transactionType
              ? (apiTransaction.transactionType as CreditCardTransactionTransactionType)
              : CreditCardTransactionTransactionType.OUTROS,
            // billPostDate is a date-only value from the API, so persist it at UTC midnight.
            billPostDate: parseBillPostDate(apiTransaction.billPostDate),
          };
          const createData = {
            creditCardId: card.id,
            creditCardAccountId: card.creditCardAccountId,
            userId: card.userId,
            ...baseData,
            billId: billIdExists ? apiTransaction.billId : null,
            creditCardBillId: creditCardBillId ?? null,
            billIdPlaceholder: apiTransaction.billId ?? null,
            providerDedupeKey,
            providerTransactionIds: [apiTransaction.transactionId],
          };
          const updateData = {
            ...baseData,
            providerDedupeKey,
            ...(apiTransaction.billId
              ? { billIdPlaceholder: apiTransaction.billId }
              : {}),
            ...(billIdExists
              ? {
                  billId: apiTransaction.billId,
                  creditCardBillId,
                }
              : {}),
          };

          try {
            const existing =
              existingRowsByProviderKey.get(providerDedupeKey) ??
              existingRowsByTransactionId.get(apiTransaction.transactionId);

            if (existing) {
              await mergeExistingTransaction(
                existing,
                apiTransaction,
                providerDedupeKey,
                updateData,
                billIdExists
              );
            } else {
              const createdRow = await prisma.creditCardTransaction.create({
                data: {
                  transactionId: apiTransaction.transactionId,
                  ...createData,
                },
                select: CREDIT_CARD_TRANSACTION_DEDUPE_SELECT,
              });
              existingRowsByTransactionId.set(
                createdRow.transactionId,
                createdRow
              );
              existingRowsByProviderKey.set(providerDedupeKey, createdRow);
              newTransactionsCount++;
            }
          } catch (error) {
            if (isUniqueConstraintError(error)) {
              captureSyncStepError(
                error,
                "syncCreditCardTransactions.providerDedupe",
                {
                  bank: isItauProvider(providerName) ? "itau" : "other",
                  stage: "credit_card_transaction_dedupe",
                  creditCardAccountId: card.creditCardAccountId,
                  userId: card.userId,
                  transactionBatchCount: transactions.length,
                },
                "warning"
              );
              const racedRow = await prisma.creditCardTransaction.findUnique({
                where: {
                  creditCardId_providerDedupeKey: {
                    creditCardId: card.id,
                    providerDedupeKey,
                  },
                },
                select: CREDIT_CARD_TRANSACTION_DEDUPE_SELECT,
              });
              if (racedRow) {
                await mergeExistingTransaction(
                  racedRow,
                  apiTransaction,
                  providerDedupeKey,
                  updateData,
                  billIdExists
                );
                synced++;
                continue;
              }
            }
            throw error;
          }

          synced++;
        }
      };

      const flushCollectedTransactions = async (force = false) => {
        while (
          collectedTransactions.length >=
            CREDIT_CARD_TRANSACTION_PERSIST_CHUNK_SIZE ||
          (force && collectedTransactions.length > 0)
        ) {
          const batchSize = force
            ? collectedTransactions.length
            : CREDIT_CARD_TRANSACTION_PERSIST_CHUNK_SIZE;
          const transactions = collectedTransactions.splice(0, batchSize);
          await persistTransactionBatch(transactions);
        }
      };

      const collectTransactions = async (
        transactions: ApiCreditCardTransaction[]
      ) => {
        if (transactions.length === 0) {
          return;
        }
        receivedTransactionsCount += transactions.length;
        collectedTransactions.push(...transactions);
        await flushCollectedTransactions();
      };

      if (effectiveFresh) {
        try {
          const response = await creditCardsApi.getCurrentTransactions(
            card.consentId,
            card.creditCardAccountId
          );
          const currentTransactions = response.data ?? [];
          if (currentTransactions.length === 0 && card.billIds.length > 0) {
            const billTransactions = await fetchBillTransactions(
              card,
              persistedBillsByCard.get(card.id) ?? []
            );
            if (billTransactions.length > 0) {
              await collectTransactions(billTransactions);
              modeUsed = "incremental_bills";
              fallbacks[card.creditCardAccountId] =
                "current_empty_bills_fallback";
            }
          } else if (currentTransactions.length > 0) {
            await collectTransactions(currentTransactions);
          }
        } catch (error) {
          captureSyncStepError(
            error,
            "syncCreditCardTransactions.currentTransactions",
            {
              creditCardAccountId: card.creditCardAccountId,
              userId: card.userId,
              consentId: card.consentId,
            }
          );
          fallbacks[card.creditCardAccountId] = "current_error";
          console.warn(
            "transactions-current failed for card; trying bills/full",
            error
          );
        }
      }

      if (
        !effectiveFresh ||
        receivedTransactionsCount === 0 ||
        fallbacks[card.creditCardAccountId] === "current_error"
      ) {
        // Try bills first when coming from incremental path
        if (
          effectiveFresh &&
          receivedTransactionsCount === 0 &&
          card.billIds.length > 0
        ) {
          const billTransactions = await fetchBillTransactions(
            card,
            persistedBillsByCard.get(card.id) ?? []
          );
          if (billTransactions.length > 0) {
            await collectTransactions(billTransactions);
            modeUsed = "incremental_bills";
            fallbacks[card.creditCardAccountId] =
              "current_error_bills_fallback";
          }
        }

        if (receivedTransactionsCount === 0) {
          modeUsed = effectiveFresh ? "fallback_full" : "full";
          const fromDate =
            card.lastTransactionUpdate || subMonths(new Date(), 12);
          const toDate = new Date();
          const fromTransactionDate = format(fromDate, "yyyy-MM-dd");
          const toTransactionDate = formatBrazilDate(toDate, "yyyy-MM-dd");

          let nextLink: string | undefined = undefined;
          let hasMore = true;
          let pageCount = 0;
          const visitedNextLinks = new Set<string>();

          while (hasMore) {
            if (pageCount >= MAX_TRANSACTION_PAGES) {
              throw new Error(
                `Credit card transactions pagination exceeded ${MAX_TRANSACTION_PAGES} pages`
              );
            }
            pageCount++;
            const searchParams = !nextLink
              ? new URLSearchParams({ fromTransactionDate, toTransactionDate })
              : undefined;

            const response = await creditCardsApi.getAllTransactions(
              card.consentId,
              card.creditCardAccountId,
              searchParams,
              nextLink
            );

            const responseNextLink = response.links?.next;
            if (responseNextLink && visitedNextLinks.has(responseNextLink)) {
              pageCountUsed = pageCount;
              repeatedNextLinkUsed =
                sanitizeNextLinkForTelemetry(responseNextLink);
              throw new Error(
                "Cyclic credit card transactions pagination detected"
              );
            }
            await collectTransactions(response.data ?? []);
            if (responseNextLink) {
              visitedNextLinks.add(responseNextLink);
            }
            nextLink = responseNextLink;
            hasMore = !!nextLink;
          }
          pageCountUsed = pageCount;
        }
      }

      await flushCollectedTransactions(true);

      const shouldAdvanceLastTransactionUpdate = shouldAdvanceCursor(
        latestTransactionDateTimeMs,
        card.lastTransactionUpdate
      );

      // When gap detection triggered a full sync but the API returned no
      // transactions, advance lastTransactionUpdate to the start of the
      // incremental window so hasGap won't re-fire indefinitely and exhaust
      // the 8/month historical quota for inactive cards.
      const gapRecoveryCursorMs =
        hasGap && latestTransactionDateTimeMs === 0
          ? subDays(nowUtcDay, freshnessDays).getTime()
          : 0;

      const nextLastTransactionUpdateMs =
        gapRecoveryCursorMs > 0
          ? gapRecoveryCursorMs
          : latestTransactionDateTimeMs;

      // Existing-only provider replays should refresh lastTransactionSync but
      // must not move the transaction cursor. Only truly new persisted rows may
      // advance it, with gap recovery as the explicit inactive-card exception.
      await prisma.creditCard.update({
        where: { id: card.id },
        data: {
          lastTransactionSync: new Date(),
          ...((newTransactionsCount > 0 &&
            shouldAdvanceLastTransactionUpdate &&
            latestTransactionDateTimeMs) ||
          gapRecoveryCursorMs > 0
            ? {
                lastTransactionUpdate: new Date(nextLastTransactionUpdateMs),
              }
            : {}),
        },
      });

      const placeholderCandidates = await prisma.creditCardTransaction.findMany(
        {
          where: {
            creditCardId: card.id,
            userId: card.userId,
            billId: null,
            billIdPlaceholder: { in: card.billIds },
          },
          select: { transactionId: true, billIdPlaceholder: true },
        }
      );

      if (placeholderCandidates.length > 0) {
        const placeholderResult = await reconcileCreditCardBillIds(
          card,
          placeholderCandidates.map(candidate => ({
            transactionId: candidate.transactionId,
            billId: candidate.billIdPlaceholder,
          })),
          { creditCardBillIdByExternalBillId }
        );
        reconciledBillIds += placeholderResult.billIdUpdated;
        reconciledBillPlaceholders +=
          placeholderResult.billIdPlaceholderUpdated;
      }

      if (reconciledBillIds > 0 || reconciledBillPlaceholders > 0) {
        logBillIdReconciliation({
          event: "billId_reconciliation",
          source: "card_transactions",
          reconciledBillIds,
          reconciledBillPlaceholders,
        });
      }

      if (
        providerDedupeKeysGenerated > 0 ||
        providerAliasesMerged > 0 ||
        billFieldsEnriched > 0
      ) {
        console.info(
          JSON.stringify({
            event: "credit_card_transaction_provider_dedupe",
            providerDedupeKeysGenerated,
            providerAliasesMerged,
            billFieldsEnriched,
          })
        );
      }

      modes[card.creditCardAccountId] = modeUsed;
      if (!observedMode || modeUsed.includes("full")) {
        observedMode = modeUsed.includes("full")
          ? SyncMode.FULL
          : SyncMode.INCREMENTAL;
      }
    } catch (error) {
      captureSyncStepError(error, "syncCreditCardTransactions.card", {
        creditCardAccountId: card.creditCardAccountId,
        userId: card.userId,
        consentId: card.consentId,
        pageCount: pageCountUsed,
        repeatedNextLink: repeatedNextLinkUsed,
      });
      console.debug("Error syncing credit card transactions", error);
      failed++;
    }
  }

  return {
    synced,
    failed,
    modes,
    fallbacks,
    observedMode: observedMode ?? SyncMode.INCREMENTAL,
  };
}
