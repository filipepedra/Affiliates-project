import { prisma } from "@/lib/prisma";
import * as Sentry from "@sentry/nextjs";
import { inngest } from "@/inngest/client";
import {
  ConsentStatus,
  ResourceStatus,
  ResourceType,
  SyncJobStatus,
  SyncMode,
  SyncTrigger,
} from "@prisma/client";
import { randomUUID } from "node:crypto";
import { getUncategorizedTransactionsWhere } from "@/lib/sync-job-progress";
import { syncNewUnifiedTransactionsWithoutCategories } from "@/lib/sync-new-unified-transactions";
import { SyncTelemetry } from "@/lib/telemetry/sync-errors";
import {
  syncConsentsForUser,
  syncAccountDetailsForUser,
  syncAccountBalances,
  syncAccountTransactions,
  syncCreditCardDetailsForUser,
  syncCreditCardBills,
  reconcileCreditCardBillTransactions,
  syncCreditCardLimits,
  syncCreditCardTransactions,
  syncResourcesInventoryForConsents,
  buildAvailableResourceKeySet,
  buildResourceWorksetKey,
  type ResourceInventoryEntry,
  SyncedAccount,
  SyncedCreditCard,
} from "@/open-finance/sync-steps";
import type { SerializedConsent } from "@/lib/serializers";
import type { SyncStep } from "@/types/sync";
import {
  SYNC_FAILURE_REASON_AUTHORISED_CONSENT_WITH_ZERO_RESOURCES,
  type SyncJobMeta,
} from "@/open-finance/sync-job-meta";
const DEGRADED_CONSENT_SAMPLE_SIZE = 5;

const STEP_PROGRESS: Record<SyncStep, number> = {
  consents: 10,
  resources: 15,
  "accounts-details": 20,
  "accounts-balance": 30,
  "account-transactions": 45,
  "credit-cards-details": 55,
  bills: 60,
  "credit-cards-limits": 65,
  "card-transactions": 75,
  unified: 90,
  "categorization-enqueued": 99,
};

// Fatal steps are required for downstream processing; failures stop the pipeline.
const FATAL_STEPS = new Set<SyncStep>(["consents", "unified"]);

export interface SyncUserPipelineInput {
  jobId: string;
  userId: string;
  trigger?: SyncTrigger;
}

async function updateJob(
  jobId: string,
  data: Partial<{
    status: SyncJobStatus;
    step: SyncStep | null;
    progressPct: number;
    message: string | null;
    error: string | null;
    meta: Partial<SyncJobMeta>;
    startedAt: Date | null;
    finishedAt: Date | null;
    mode: SyncMode;
  }>
) {
  if (data.meta) {
    const current = await prisma.syncJob.findUnique({
      where: { id: jobId },
      select: { meta: true },
    });
    const currentMeta = ((current?.meta as SyncJobMeta | null) ??
      {}) as Partial<SyncJobMeta>;
    const nextMeta = { ...currentMeta, ...data.meta } as Partial<SyncJobMeta>;
    if (
      currentMeta.stepErrors &&
      typeof currentMeta.stepErrors === "object" &&
      data.meta.stepErrors &&
      typeof data.meta.stepErrors === "object"
    ) {
      nextMeta.stepErrors = {
        ...(currentMeta.stepErrors as Partial<Record<SyncStep, string>>),
        ...(data.meta.stepErrors as Partial<Record<SyncStep, string>>),
      };
    }
    if (
      currentMeta.stepStatus &&
      typeof currentMeta.stepStatus === "object" &&
      data.meta.stepStatus &&
      typeof data.meta.stepStatus === "object"
    ) {
      nextMeta.stepStatus = {
        ...(currentMeta.stepStatus as Partial<
          Record<SyncStep, "success" | "failed">
        >),
        ...(data.meta.stepStatus as Partial<
          Record<SyncStep, "success" | "failed">
        >),
      };
    }
    data.meta = nextMeta;
  }

  await prisma.syncJob.update({ where: { id: jobId }, data });
}

async function withStep(
  jobId: string,
  step: SyncStep,
  fn: () => Promise<void>,
  opts: { fatal?: boolean } = {}
) {
  await updateJob(jobId, {
    step,
    progressPct: STEP_PROGRESS[step],
  });

  try {
    await fn();
    await updateJob(jobId, {
      meta: {
        stepStatus: {
          [step]: "success",
        },
      },
    });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    SyncTelemetry.captureStepError(step, error, { jobId, step });
    await updateJob(jobId, {
      message: `Step ${step} failed: ${message}`,
      meta: {
        stepErrors: {
          [step]: message,
        },
        stepStatus: {
          [step]: "failed",
        },
      },
      ...(opts.fatal
        ? {
            status: SyncJobStatus.ERROR,
            error: message,
            finishedAt: new Date(),
          }
        : {}),
    });

    if (opts.fatal) {
      throw error;
    }
    return false;
  }
}

/**
 * Executes the end-to-end Open Finance sync pipeline for a user.
 *
 * Updates SyncJob state, progress, and meta details for each step, and
 * dispatches downstream categorization when complete.
 */
export async function syncUserPipeline({
  jobId,
  userId,
  trigger = SyncTrigger.CLIENT,
}: SyncUserPipelineInput) {
  const syncRunId = randomUUID();
  SyncTelemetry.setContextTags({
    jobId,
    userId,
    trigger,
  });

  const user = await prisma.user.findUnique({ where: { id: userId } });
  const cpfNumbers = user?.cpf?.replace(/\D/g, "") ?? "";

  await updateJob(jobId, {
    status: SyncJobStatus.RUNNING,
    startedAt: new Date(),
    message: "Sync started",
    meta: { syncRunId },
  });

  let approvedConsents: SerializedConsent[] = [];
  let resourceInventoryByConsent = new Map<string, ResourceInventoryEntry[]>();
  let availableAccountResourceKeys = new Set<string>();
  let availableCardResourceKeys = new Set<string>();
  let hasResourceBaseline = false;
  let accounts: SyncedAccount[] = [];
  let creditCards: SyncedCreditCard[] = [];
  let observedMode: SyncMode | null = null;
  let resourcesAvailableAccounts = 0;
  let resourcesAvailableCards = 0;

  await withStep(
    jobId,
    "consents",
    async () => {
      const consentsResult = await syncConsentsForUser(cpfNumbers, userId);
      const consents = consentsResult.consents.filter(
        (consent): consent is SerializedConsent => Boolean(consent)
      );
      approvedConsents = consents.filter(c => c.status === "AUTHORISED");
      await updateJob(jobId, {
        message: `Consents synced: ${consentsResult.synced}`,
        meta: { consentsSynced: consentsResult.synced },
      });
    },
    { fatal: FATAL_STEPS.has("consents") }
  );

  let accountsForWork: SyncedAccount[] = [];
  try {
    const dbAccountAccesses = await prisma.userAccountAccess.findMany({
      where: {
        userId,
        consent: { status: ConsentStatus.AUTHORISED },
      },
      select: {
        accountId: true,
        accountDbId: true,
        consentId: true,
        account: {
          select: {
            lastTransactionUpdate: true,
            lastTransactionSync: true,
          },
        },
      },
    });
    accountsForWork = dbAccountAccesses.map(accountAccess => ({
      id: accountAccess.accountDbId,
      accountId: accountAccess.accountId,
      consentId: accountAccess.consentId,
      lastTransactionUpdate: accountAccess.account.lastTransactionUpdate,
      lastTransactionSync: accountAccess.account.lastTransactionSync,
      userId,
    }));
  } catch {
    // If DB access fails, keep an empty baseline so API results can still proceed.
    accountsForWork = [];
  }

  try {
    const availableResources = await prisma.resource.findMany({
      where: {
        consent: { userId, status: ConsentStatus.AUTHORISED },
        status: ResourceStatus.AVAILABLE,
        type: { in: [ResourceType.ACCOUNT, ResourceType.CREDIT_CARD_ACCOUNT] },
      },
      select: {
        consentId: true,
        resourceId: true,
        type: true,
      },
    });
    for (const resource of availableResources) {
      const key = buildResourceWorksetKey(
        resource.consentId,
        resource.resourceId
      );
      if (resource.type === ResourceType.ACCOUNT) {
        availableAccountResourceKeys.add(key);
      } else if (resource.type === ResourceType.CREDIT_CARD_ACCOUNT) {
        availableCardResourceKeys.add(key);
      }
    }
    hasResourceBaseline = true;
    accountsForWork = accountsForWork.filter(account =>
      availableAccountResourceKeys.has(
        buildResourceWorksetKey(account.consentId, account.accountId)
      )
    );
  } catch (error) {
    // If resource inventory read fails, keep previously loaded workset.
    SyncTelemetry.captureStepError(
      "resource-baseline.load",
      error,
      { jobId, userId },
      "warning"
    );
    console.warn("Failed to load baseline resource inventory from DB", {
      error,
    });
  }

  await withStep(jobId, "resources", async () => {
    const resourcesSummary = await syncResourcesInventoryForConsents(
      approvedConsents.map(consent => consent.consentId),
      { jobId }
    );
    resourceInventoryByConsent = resourcesSummary.byConsent;
    availableAccountResourceKeys = buildAvailableResourceKeySet(
      resourceInventoryByConsent,
      ResourceType.ACCOUNT
    );
    availableCardResourceKeys = buildAvailableResourceKeySet(
      resourceInventoryByConsent,
      ResourceType.CREDIT_CARD_ACCOUNT
    );

    await updateJob(jobId, {
      message: `Resources synced: ${resourcesSummary.resourcesSynced}`,
      meta: {
        resourcesSynced: resourcesSummary.resourcesSynced,
        resourcesAvailableAccounts: resourcesSummary.resourcesAvailableAccounts,
        resourcesAvailableCards: resourcesSummary.resourcesAvailableCards,
        resourcesUnavailable: resourcesSummary.resourcesUnavailable,
        resourcesRefreshFailedCount:
          resourcesSummary.refreshFailedConsentIds.length,
        resourcesReauthorizationRequiredCount:
          resourcesSummary.reauthorizationRequiredConsentIds.length,
        resourcesRefreshFailedConsentIdsSample:
          resourcesSummary.refreshFailedConsentIds.slice(0, 5),
      },
    });
    resourcesAvailableAccounts = resourcesSummary.resourcesAvailableAccounts;
    resourcesAvailableCards = resourcesSummary.resourcesAvailableCards;

    if (resourcesSummary.hadRefreshFailures) {
      if (resourcesSummary.reauthorizationRequiredConsentIds.length > 0) {
        throw new Error(
          `Resource refresh failed for ${resourcesSummary.refreshFailedConsentIds.length} consent(s); ${resourcesSummary.reauthorizationRequiredConsentIds.length} consent(s) now require reconnection`
        );
      }
      throw new Error(
        `Resource refresh failed for ${resourcesSummary.refreshFailedConsentIds.length} consent(s): ${resourcesSummary.refreshFailedConsentIds.join(", ")}`
      );
    }

    const hasAuthorisedConsentsButNoResourceWorkset =
      approvedConsents.length > 0 &&
      resourcesSummary.resourcesAvailableAccounts === 0 &&
      resourcesSummary.resourcesAvailableCards === 0;

    if (hasAuthorisedConsentsButNoResourceWorkset) {
      const warningContext = {
        jobId,
        userId,
        approvedConsentsCount: approvedConsents.length,
        resourcesAvailableAccounts: resourcesSummary.resourcesAvailableAccounts,
        resourcesAvailableCards: resourcesSummary.resourcesAvailableCards,
      };

      console.warn(
        "AUTHORISED_CONSENTS_WITHOUT_RESOURCE_WORKSET",
        warningContext
      );
      Sentry.captureMessage("AUTHORISED_CONSENTS_WITHOUT_RESOURCE_WORKSET", {
        level: "warning",
        extra: warningContext,
      });
    }
  });

  await withStep(jobId, "accounts-details", async () => {
    const accountsResult = await syncAccountDetailsForUser(
      approvedConsents,
      userId,
      resourceInventoryByConsent
    );

    if (accountsResult.rejectedConsentIds.length > 0) {
      const rejectedConsentIds = new Set(accountsResult.rejectedConsentIds);
      approvedConsents = approvedConsents.filter(
        consent => !rejectedConsentIds.has(consent.consentId)
      );
      rejectedConsentIds.forEach(consentId => {
        resourceInventoryByConsent.delete(consentId);
      });
      availableAccountResourceKeys = buildAvailableResourceKeySet(
        resourceInventoryByConsent,
        ResourceType.ACCOUNT
      );
      availableCardResourceKeys = buildAvailableResourceKeySet(
        resourceInventoryByConsent,
        ResourceType.CREDIT_CARD_ACCOUNT
      );
    }

    accounts = accountsResult.accounts;

    const merged = new Map<string, SyncedAccount>();
    for (const dbAccount of accountsForWork) {
      merged.set(dbAccount.accountId, dbAccount);
    }
    for (const apiAccount of accounts) {
      merged.set(apiAccount.accountId, apiAccount);
    }
    accountsForWork = Array.from(merged.values()).filter(account =>
      availableAccountResourceKeys.has(
        buildResourceWorksetKey(account.consentId, account.accountId)
      )
    );

    await updateJob(jobId, {
      message: `Accounts details refreshed: ${accountsResult.synced}; skipped fresh: ${accountsResult.skippedFresh}`,
      meta: {
        // Keep legacy key for existing clients consuming job metadata.
        accountsSynced: accountsResult.synced + accountsResult.skippedFresh,
        accountsDetailsRefreshed: accountsResult.synced,
        accountsDetailsSkippedFresh: accountsResult.skippedFresh,
        accountsSource: accounts.length > 0 ? "api" : "db_fallback",
        accountsTotalForWork: accountsForWork.length,
      },
    });
    console.info("Account details sync summary", {
      refreshed: accountsResult.synced,
      skippedFresh: accountsResult.skippedFresh,
      failed: accountsResult.failed ?? 0,
    });
  });

  await withStep(jobId, "accounts-balance", async () => {
    const balancesResult = await syncAccountBalances(accountsForWork);
    await updateJob(jobId, {
      message: `Balances synced: ${balancesResult.synced}`,
      meta: {
        accountBalancesSynced: balancesResult.synced,
        accountBalancesFailed: balancesResult.failed,
      },
    });
  });

  await withStep(jobId, "account-transactions", async () => {
    const txResult = await syncAccountTransactions(accountsForWork);
    observedMode = txResult.observedMode;
    if (observedMode) {
      await updateJob(jobId, { mode: observedMode });
      SyncTelemetry.setContextTags({ mode: observedMode });
    }
    await updateJob(jobId, {
      message: `Account transactions synced: ${txResult.synced}`,
      meta: {
        accountTransactionsSynced: txResult.synced,
        accountTransactionModes: txResult.modes,
      },
    });
  });

  let creditCardsForWork: SyncedCreditCard[] = [];
  try {
    const dbCards = await prisma.creditCard.findMany({
      where: { userId },
      select: {
        id: true,
        creditCardAccountId: true,
        consentId: true,
        lastTransactionUpdate: true,
        lastTransactionSync: true,
        userId: true,
      },
    });
    creditCardsForWork = dbCards.map(card => ({
      id: card.id,
      creditCardAccountId: card.creditCardAccountId,
      consentId: card.consentId,
      lastTransactionUpdate: card.lastTransactionUpdate,
      lastTransactionSync: card.lastTransactionSync,
      userId: card.userId,
      billIds: [],
    }));
    if (hasResourceBaseline) {
      creditCardsForWork = creditCardsForWork.filter(card =>
        availableCardResourceKeys.has(
          buildResourceWorksetKey(card.consentId, card.creditCardAccountId)
        )
      );
    }
  } catch {
    // If DB access fails, keep an empty baseline so API results can still proceed.
    creditCardsForWork = [];
  }

  await withStep(jobId, "credit-cards-details", async () => {
    const cardsResult = await syncCreditCardDetailsForUser(
      approvedConsents,
      userId,
      resourceInventoryByConsent
    );
    creditCards = cardsResult.creditCards;

    const merged = new Map<string, SyncedCreditCard>();
    for (const dbCard of creditCardsForWork) {
      merged.set(dbCard.creditCardAccountId, dbCard);
    }
    for (const apiCard of creditCards) {
      merged.set(apiCard.creditCardAccountId, apiCard);
    }
    creditCardsForWork = Array.from(merged.values()).filter(card =>
      availableCardResourceKeys.has(
        buildResourceWorksetKey(card.consentId, card.creditCardAccountId)
      )
    );

    await updateJob(jobId, {
      message: `Credit card details refreshed: ${cardsResult.synced}; skipped fresh: ${cardsResult.skippedFresh}`,
      meta: {
        // Keep legacy key for existing clients consuming job metadata.
        creditCardsSynced: cardsResult.synced + cardsResult.skippedFresh,
        creditCardsDetailsRefreshed: cardsResult.synced,
        creditCardsDetailsSkippedFresh: cardsResult.skippedFresh,
        creditCardsSource: creditCards.length > 0 ? "api" : "db_fallback",
        creditCardsTotalForWork: creditCardsForWork.length,
      },
    });
    console.info("Credit card details sync summary", {
      refreshed: cardsResult.synced,
      skippedFresh: cardsResult.skippedFresh,
      failed: cardsResult.failed ?? 0,
    });
  });

  const hasAuthorisedConsentsWithZeroResources =
    approvedConsents.length > 0 &&
    resourcesAvailableAccounts === 0 &&
    resourcesAvailableCards === 0 &&
    accountsForWork.length === 0 &&
    creditCardsForWork.length === 0;

  if (hasAuthorisedConsentsWithZeroResources) {
    const consentIdsSample = approvedConsents
      .map(consent => consent.consentId)
      .filter(
        consentId => typeof consentId === "string" && consentId.length > 0
      )
      .slice(0, DEGRADED_CONSENT_SAMPLE_SIZE);

    await updateJob(jobId, {
      meta: {
        syncFailureReason:
          SYNC_FAILURE_REASON_AUTHORISED_CONSENT_WITH_ZERO_RESOURCES,
        degradedAuthorisedZeroResourcesDetected: true,
        degradedAuthorisedZeroResourcesDetectedAt: new Date().toISOString(),
        degradedAuthorisedZeroResourcesConsentsCount: approvedConsents.length,
        degradedAuthorisedZeroResourcesResourcesAvailableAccounts:
          resourcesAvailableAccounts,
        degradedAuthorisedZeroResourcesResourcesAvailableCards:
          resourcesAvailableCards,
        degradedAuthorisedZeroResourcesAccountsTotalForWork:
          accountsForWork.length,
        degradedAuthorisedZeroResourcesCreditCardsTotalForWork:
          creditCardsForWork.length,
        degradedAuthorisedZeroResourcesConsentIdsSample: consentIdsSample,
      },
    });

    Sentry.captureMessage(
      "sync degraded: authorised consent with zero resources",
      {
        level: "warning",
        tags: {
          domain: "sync",
          stage: "pipeline.detect-degraded-zero-resources",
          reason: SYNC_FAILURE_REASON_AUTHORISED_CONSENT_WITH_ZERO_RESOURCES,
        },
        extra: {
          jobId,
          userId,
          authorisedConsentsCount: approvedConsents.length,
          resourcesAvailableAccounts,
          resourcesAvailableCards,
          accountsTotalForWork: accountsForWork.length,
          creditCardsTotalForWork: creditCardsForWork.length,
        },
      }
    );
    console.warn(
      "Detected degraded sync condition: zero resources for authorised consents",
      {
        jobId,
        userId,
        reason: SYNC_FAILURE_REASON_AUTHORISED_CONSENT_WITH_ZERO_RESOURCES,
        authorisedConsentsCount: approvedConsents.length,
        resourcesAvailableAccounts,
        resourcesAvailableCards,
        accountsTotalForWork: accountsForWork.length,
        creditCardsTotalForWork: creditCardsForWork.length,
        consentIdsSample,
      }
    );
  }

  await withStep(jobId, "bills", async () => {
    const billsResult = await syncCreditCardBills(creditCardsForWork);
    const reconciliationResult = await reconcileCreditCardBillTransactions(
      creditCardsForWork,
      billsResult.newBillIdsByCard
    );
    await updateJob(jobId, {
      message: `Bills synced: ${billsResult.synced}`,
      meta: { billsSynced: billsResult.synced },
    });
    if (
      reconciliationResult.reconciledBillIds > 0 ||
      reconciliationResult.reconciledBillPlaceholders > 0
    ) {
      await updateJob(jobId, {
        meta: {
          billTransactionsReconciled: reconciliationResult.reconciledBillIds,
          billPlaceholdersReconciled:
            reconciliationResult.reconciledBillPlaceholders,
        },
      });
    }
  });

  await withStep(jobId, "credit-cards-limits", async () => {
    const limitsResult = await syncCreditCardLimits(
      creditCardsForWork,
      approvedConsents
    );
    await updateJob(jobId, {
      message: `Limits synced: ${limitsResult.synced}`,
      meta: {
        creditCardLimitsSynced: limitsResult.synced,
        creditCardLimitsFailed: limitsResult.failed,
      },
    });
  });

  await withStep(jobId, "card-transactions", async () => {
    const txResult = await syncCreditCardTransactions(creditCardsForWork);
    observedMode =
      observedMode === SyncMode.FULL || txResult.observedMode === SyncMode.FULL
        ? SyncMode.FULL
        : (observedMode ?? txResult.observedMode);
    if (observedMode) {
      await updateJob(jobId, { mode: observedMode });
      SyncTelemetry.setContextTags({ mode: observedMode });
    }
    await updateJob(jobId, {
      message: `Card transactions synced: ${txResult.synced}`,
      meta: {
        creditCardTransactionsSynced: txResult.synced,
        creditCardTransactionModes: txResult.modes,
        creditCardFallbacks: txResult.fallbacks,
      },
    });
  });

  await withStep(jobId, "unified", async () => {
    await syncNewUnifiedTransactionsWithoutCategories(userId);
  });

  const categorizationEnqueued = await withStep(
    jobId,
    "categorization-enqueued",
    async () => {
      const categorizationTotal = await prisma.unifiedTransactions.count({
        where: getUncategorizedTransactionsWhere(userId),
      });

      await updateJob(jobId, {
        meta: { categorizationTotal },
      });

      await inngest.send({
        name: "transaction/categorize.requested",
        data: { userId, jobId, syncRunId },
      });
    }
  );

  if (!categorizationEnqueued) {
    const enqueueFailureMessage =
      "Falha ao enfileirar categorização das transações.";
    await updateJob(jobId, {
      status: SyncJobStatus.ERROR,
      step: "categorization-enqueued",
      progressPct: STEP_PROGRESS["categorization-enqueued"],
      message: enqueueFailureMessage,
      error: enqueueFailureMessage,
      finishedAt: new Date(),
    });
    return;
  }

  await updateJob(jobId, {
    status: SyncJobStatus.RUNNING,
    progressPct: STEP_PROGRESS["categorization-enqueued"],
    step: "categorization-enqueued",
    message: "Categorizando transações...",
    error: null,
    finishedAt: null,
  });
}
