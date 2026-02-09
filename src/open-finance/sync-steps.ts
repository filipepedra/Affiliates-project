import { prisma } from "@/lib/prisma";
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
import { logOpenFinanceError } from "@/open-finance/helper";
import { serializeConsent } from "@/lib/serializers";
import type { SerializedConsent } from "@/lib/serializers";
import { isAfter, subMonths, subDays, format } from "date-fns";
import {
  ConsentStatus,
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
import * as Sentry from "@sentry/nextjs";

export type SyncedAccount = {
  accountId: string;
  consentId: string;
  lastTransactionUpdate: Date | null;
  lastTransactionSync: Date | null;
  userId: string;
};

export type SyncedCreditCard = {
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
  status?: ConsentStatus | null;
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

type BillIdReconciliationLogSource = "new_bills" | "card_transactions";

type BillIdReconciliationLogPayload = {
  event: "billId_reconciliation";
  source: BillIdReconciliationLogSource;
  reconciledBillIds: number;
  reconciledBillPlaceholders: number;
  creditCardAccountId?: string;
};

type SyncSeverity = "fatal" | "non-fatal" | "warning";
type SentryLevel = "error" | "warning" | "info" | "debug";
const SENTRY_LEVEL_BY_SEVERITY: Record<SyncSeverity, SentryLevel> = {
  fatal: "error",
  "non-fatal": "warning",
  warning: "warning",
};
const SENSITIVE_EXTRA_KEY =
  /(cpf|cnpj|document|token|secret|authorization|password|number|checkdigit|branchcode|partie|identification|transactionname)/i;
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const CPF_PATTERN = /\b\d{11}\b/g;
const CNPJ_PATTERN = /\b\d{14}\b/g;
const LONG_DIGIT_PATTERN = /\b\d{8,}\b/g;
const MAX_SANITIZED_LENGTH = 500;

function logBillIdReconciliation(payload: BillIdReconciliationLogPayload) {
  console.log(JSON.stringify(payload));
}

function sanitizeTelemetryString(value: string) {
  const sanitized = value
    .replace(EMAIL_PATTERN, "[REDACTED_EMAIL]")
    .replace(CPF_PATTERN, "[REDACTED_CPF]")
    .replace(CNPJ_PATTERN, "[REDACTED_CNPJ]")
    .replace(LONG_DIGIT_PATTERN, "[REDACTED_NUMBER]");
  if (sanitized.length <= MAX_SANITIZED_LENGTH) {
    return sanitized;
  }
  return `${sanitized.slice(0, MAX_SANITIZED_LENGTH)}...[TRUNCATED]`;
}

function sanitizeTelemetryExtra(value: unknown, key = "", depth = 0): unknown {
  if (depth > 4) {
    return "[TRUNCATED_DEPTH]";
  }

  if (typeof value === "string") {
    return SENSITIVE_EXTRA_KEY.test(key)
      ? "[REDACTED]"
      : sanitizeTelemetryString(value);
  }

  if (typeof value === "number") {
    return SENSITIVE_EXTRA_KEY.test(key) ? "[REDACTED]" : value;
  }

  if (Array.isArray(value)) {
    return value.map(item => sanitizeTelemetryExtra(item, key, depth + 1));
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        sanitizeTelemetryExtra(v, k, depth + 1),
      ])
    );
  }

  return value;
}

function captureSyncStepError(
  error: unknown,
  stage: string,
  extra?: Record<string, unknown>,
  severity: SyncSeverity = "non-fatal"
) {
  const errorType =
    (error as { constructor?: { name?: string } } | null)?.constructor?.name ??
    typeof error;
  const errorMessage =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : String(error);
  const safeErrorMessage = sanitizeTelemetryString(errorMessage);
  const capturedError = new Error(safeErrorMessage);
  if (error instanceof Error && error.stack) {
    capturedError.stack = sanitizeTelemetryString(error.stack);
  }
  const sanitizedExtra = sanitizeTelemetryExtra(extra ?? {});
  Sentry.captureException(capturedError, {
    level: SENTRY_LEVEL_BY_SEVERITY[severity],
    tags: {
      domain: "sync",
      stage,
      severity,
    },
    extra: {
      ...(sanitizedExtra as Record<string, unknown>),
      errorType,
      errorMessage: safeErrorMessage,
      timestamp: new Date().toISOString(),
    },
  });
}

function startOfUtcDay(date: Date) {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
}

function isFresh(lastSync: Date | null, freshnessDays: number) {
  if (!lastSync) return false;
  const threshold = subDays(startOfUtcDay(new Date()), freshnessDays);
  return startOfUtcDay(new Date(lastSync)) > threshold;
}

function hasRequiredPermissions(
  consent: { permissions?: string[] },
  required: readonly string[]
) {
  const consentPerms = consent.permissions ?? [];
  return required.every(permission => consentPerms.includes(permission));
}

function extractResources(response: unknown): Resources[] {
  if (Array.isArray(response)) {
    return response as Resources[];
  }
  const data = (response as { data?: Resources[] } | null)?.data;
  return Array.isArray(data) ? data : [];
}

function isLinkNotFoundError(error: unknown) {
  const errMsg = error instanceof Error ? error.message : String(error);
  if (errMsg.includes("LINK_NAO_ENCONTRADO")) {
    return true;
  }

  const code = (
    error as { response?: { data?: { errors?: { code?: string }[] } } }
  )?.response?.data?.errors?.[0]?.code;
  return code === "LINK_NAO_ENCONTRADO";
}

async function syncAccountsFromResources(
  consentId: string,
  userId: string
): Promise<{
  accounts: SyncedAccount[];
  missingAccountIds: string[];
}> {
  const resourcesResponse = await getAvailableResources(consentId);
  const resources = extractResources(resourcesResponse);
  const accountResources = resources.filter(
    resource => resource.type === "ACCOUNT" && resource.status === "AVAILABLE"
  );

  if (accountResources.length === 0) {
    return { accounts: [], missingAccountIds: [] };
  }

  console.warn(
    `Accounts list not available for consent ${consentId}; falling back to resources.`
  );

  const synced: SyncedAccount[] = [];
  const missingAccountIds: string[] = [];
  for (const resource of accountResources) {
    const update = await prisma.account.updateMany({
      where: {
        accountId: resource.resourceId,
        userId,
      },
      data: {
        consentId,
      },
    });

    if (update.count === 0) {
      missingAccountIds.push(resource.resourceId);
      console.warn(
        `Account resource ${resource.resourceId} not found for user ${userId}; skipping consent update.`
      );
      continue;
    }

    try {
      const details = await accountsApi.getAccountById(
        consentId,
        resource.resourceId
      );
      const partialData: Partial<{
        type: string;
        compeCode: string;
        number: string;
        checkDigit: string;
        branchCode: string;
        subtype: string | null;
        currency: string;
      }> = {};

      if (details?.type) partialData.type = details.type;
      if (details?.compeCode) partialData.compeCode = details.compeCode;
      if (details?.number) partialData.number = details.number;
      if (details?.checkDigit) partialData.checkDigit = details.checkDigit;
      if (details?.branchCode) partialData.branchCode = details.branchCode;
      if (details?.subtype) partialData.subtype = details.subtype ?? null;
      if (details?.currency) partialData.currency = details.currency;

      if (Object.keys(partialData).length > 0) {
        await prisma.account.update({
          where: { accountId: resource.resourceId },
          data: partialData,
        });
      }
    } catch (error) {
      captureSyncStepError(error, "syncAccountsFromResources.getAccountById", {
        consentId,
        userId,
        resourceId: resource.resourceId,
      });
      console.warn(
        `Account details unavailable for resource ${resource.resourceId} under consent ${consentId}.`,
        error
      );
    }

    const account = await prisma.account.findUnique({
      where: { accountId: resource.resourceId },
      select: {
        accountId: true,
        consentId: true,
        lastTransactionUpdate: true,
        lastTransactionSync: true,
        userId: true,
      },
    });

    if (account) {
      synced.push(account as SyncedAccount);
    }
  }

  return { accounts: synced, missingAccountIds };
}

async function syncCreditCardsFromResources(
  consentId: string,
  userId: string
): Promise<SyncedCreditCard[]> {
  const resourcesResponse = await getAvailableResources(consentId);
  const resources = extractResources(resourcesResponse);
  const cardResources = resources.filter(
    resource =>
      resource.type === "CREDIT_CARD_ACCOUNT" && resource.status === "AVAILABLE"
  );

  if (cardResources.length === 0) {
    return [];
  }

  console.warn(
    `Credit card list not available for consent ${consentId}; falling back to resources.`
  );

  const synced: SyncedCreditCard[] = [];
  for (const resource of cardResources) {
    const update = await prisma.creditCard.updateMany({
      where: {
        creditCardAccountId: resource.resourceId,
        userId,
      },
      data: {
        consentId,
      },
    });

    if (update.count === 0) {
      console.warn(
        `Credit card resource ${resource.resourceId} not found for user ${userId}; skipping consent update.`
      );
      continue;
    }

    try {
      const details = await creditCardsApi.getCreditCardById(
        consentId,
        resource.resourceId
      );
      const partialData: Partial<{
        name: string;
        productType: string;
        productAdditionalInfo: string | null;
        creditCardNetwork: string;
        networkAdditionalInfo: string | null;
      }> = {};

      if (details?.name) partialData.name = details.name;
      if (details?.productType) partialData.productType = details.productType;
      if (details?.productAdditionalInfo) {
        partialData.productAdditionalInfo = details.productAdditionalInfo;
      }
      if (details?.creditCardNetwork)
        partialData.creditCardNetwork = details.creditCardNetwork;
      if (details?.networkAdditionalInfo) {
        partialData.networkAdditionalInfo = details.networkAdditionalInfo;
      }

      if (Object.keys(partialData).length > 0) {
        await prisma.creditCard.update({
          where: { creditCardAccountId: resource.resourceId },
          data: partialData,
        });
      }
    } catch (error) {
      captureSyncStepError(error, "syncCreditCardsFromResources.getCardById", {
        consentId,
        userId,
        resourceId: resource.resourceId,
      });
      console.warn(
        `Credit card details unavailable for resource ${resource.resourceId} under consent ${consentId}.`,
        error
      );
    }

    const card = await prisma.creditCard.findUnique({
      where: { creditCardAccountId: resource.resourceId },
      select: {
        creditCardAccountId: true,
        consentId: true,
        lastTransactionUpdate: true,
        lastTransactionSync: true,
        userId: true,
      },
    });

    if (card) {
      synced.push({
        ...(card as SyncedCreditCard),
        billIds: [],
      });
    }
  }

  return synced;
}

async function handlePotentiallyUnhealthyConsent(
  consent: { consentId: string },
  error: unknown,
  stage: string
) {
  const errMsg = error instanceof Error ? error.message : String(error);
  if (errMsg.includes("401") || errMsg.includes("expired")) {
    await prisma.consent.update({
      where: { consentId: consent.consentId },
      data: {
        status: ConsentStatus.REJECTED,
        statusUpdateDateTime: new Date(),
      },
    });
    console.warn(
      `Consent ${consent.consentId} set to REJECTED due to error at ${stage}`
    );
  }
}

export async function syncConsentsForUser(cpf: string, userId: string) {
  let apiConsents: ApiConsent[] = [];
  apiConsents = await getConsentList(cpf);

  const results = await Promise.all(
    apiConsents
      .filter(consent => {
        if (!consent.statusUpdateDateTime) return false;
        return isAfter(
          new Date(consent.statusUpdateDateTime),
          new Date("2025-07-15")
        );
      })
      .map(async apiConsent => {
        const existingConsent = await prisma.consent.findUnique({
          where: { consentId: apiConsent.id },
          select: {
            status: true,
            statusUpdateDateTime: true,
          },
        });

        const baseData = {
          permissions: apiConsent.permissions,
          creationDateTime: new Date(apiConsent.creationDateTime),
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
          const fullConsent = await prisma.consent.findUnique({
            where: { consentId: apiConsent.id },
          });
          return fullConsent ? serializeConsent(fullConsent) : null;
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

        return serializeConsent(result);
      })
  );

  const consents = results.filter((consent): consent is SerializedConsent =>
    Boolean(consent)
  );
  const synced = consents.length;
  return {
    synced,
    failed: apiConsents.length - synced,
    consents,
  };
}

export async function syncAccountDetailsForUser(
  approvedConsents: ConsentWithPermissions[],
  userId: string
) {
  let totalSynced = 0;
  let totalFailed = 0;
  const allAccounts: SyncedAccount[] = [];
  const fallbackMissingAccountIds: string[] = [];

  const accountConsents = approvedConsents.filter(consent =>
    hasRequiredPermissions(consent, ACCOUNT_PERMISSIONS_REQUIRED)
  );

  for (const consent of accountConsents) {
    try {
      const apiAccounts = await accountsApi.getAllAccounts(consent.consentId);

      for (const apiAccount of apiAccounts) {
        try {
          const accountDetails = await accountsApi
            .getAccountById(consent.consentId, apiAccount.accountId)
            .catch(error => {
              logOpenFinanceError(
                `Error fetching account details for ID: ${apiAccount.accountId}`,
                error
              );
              return null;
            });

          const data = {
            brandName: apiAccount.brandName,
            companyCnpj: apiAccount.companyCnpj,
            type: apiAccount.type,
            compeCode: apiAccount.compeCode,
            number: apiAccount.number,
            checkDigit: apiAccount.checkDigit,
            branchCode: apiAccount.branchCode,
            subtype: accountDetails?.subtype ?? null,
            currency: accountDetails?.currency ?? "BRL",
          };

          const account = await prisma.account.upsert({
            where: { accountId: apiAccount.accountId },
            create: {
              accountId: apiAccount.accountId,
              consentId: consent.consentId,
              userId,
              ...data,
              availableAmount: 0,
              availableAmountCurrency: "BRL",
              blockedAmount: 0,
              blockedAmountCurrency: "BRL",
              automaticallyInvestedAmount: 0,
              automaticallyInvestedAmountCurrency: "BRL",
              balanceUpdateDateTime: null,
            },
            update: {
              ...data,
              consentId: consent.consentId,
            },
          });

          allAccounts.push({
            accountId: account.accountId,
            consentId: account.consentId,
            lastTransactionUpdate: account.lastTransactionUpdate,
            lastTransactionSync: account.lastTransactionSync,
            userId: account.userId,
          });
          totalSynced++;
        } catch (error) {
          captureSyncStepError(error, "syncAccountDetailsForUser.upsert", {
            userId,
            consentId: consent.consentId,
            accountId: apiAccount.accountId,
          });
          console.debug(
            `Error syncing account ${apiAccount.accountId}:`,
            error
          );
          totalFailed++;
        }
      }
    } catch (error) {
      if (isLinkNotFoundError(error)) {
        try {
          const fallbackResult = await syncAccountsFromResources(
            consent.consentId,
            userId
          );
          if (fallbackResult.accounts.length > 0) {
            allAccounts.push(...fallbackResult.accounts);
            totalSynced += fallbackResult.accounts.length;
          }

          if (fallbackResult.missingAccountIds.length > 0) {
            fallbackMissingAccountIds.push(...fallbackResult.missingAccountIds);
            totalFailed += fallbackResult.missingAccountIds.length;
          }

          if (
            fallbackResult.accounts.length === 0 &&
            fallbackResult.missingAccountIds.length === 0
          ) {
            totalFailed++;
          }
        } catch (fallbackError) {
          captureSyncStepError(
            fallbackError,
            "syncAccountDetailsForUser.resourcesFallback",
            {
              userId,
              consentId: consent.consentId,
            }
          );
          await handlePotentiallyUnhealthyConsent(
            consent,
            fallbackError,
            "fetch de contas"
          );
          totalFailed++;
        }
      } else {
        captureSyncStepError(
          error,
          "syncAccountDetailsForUser.getAllAccounts",
          {
            userId,
            consentId: consent.consentId,
          }
        );
        await handlePotentiallyUnhealthyConsent(
          consent,
          error,
          "fetch de contas"
        );
        totalFailed++;
      }
    }
  }

  return {
    synced: totalSynced,
    failed: totalFailed,
    accounts: allAccounts,
    fallbackMissingCount: fallbackMissingAccountIds.length,
    fallbackMissingAccountIds,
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
          const balance = await accountsApi.getBalance(
            account.consentId,
            account.accountId
          );

          await prisma.account.update({
            where: { accountId: account.accountId },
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
          logOpenFinanceError(
            `Error fetching/updating balance for ID: ${account.accountId}`,
            error
          );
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
  const modes: Record<string, "incremental" | "full" | "fallback_full"> = {};
  let observedMode: SyncMode | null = null;

  for (const account of accounts) {
    try {
      const fresh = isFresh(account.lastTransactionSync, freshnessDays);
      let modeUsed: "incremental" | "full" | "fallback_full" = fresh
        ? "incremental"
        : "full";
      let latestTransactionDateTimeMs = 0;
      let newTransactionsCount = 0;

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
        if (transactionIds.length > 0) {
          const existing = await prisma.transaction.findMany({
            where: { transactionId: { in: transactionIds } },
            select: { transactionId: true },
          });
          const existingIds = new Set(existing.map(e => e.transactionId));
          newTransactionsCount += transactionIds.filter(
            id => !existingIds.has(id)
          ).length;
        }

        for (const apiTransaction of transactions) {
          const data = {
            accountId: account.accountId,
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
            userId: account.userId,
          };

          await prisma.transaction.upsert({
            where: { transactionId: apiTransaction.transactionId },
            create: {
              transactionId: apiTransaction.transactionId,
              ...data,
            },
            update: data,
          });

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
              `transactions-current returned empty for account ${account.accountId}, skipping full sync`
            );
          } else {
            await processTransactions(currentTransactions);
          }
        } catch (error) {
          console.warn(
            `transactions-current failed for account ${account.accountId}, falling back to full`,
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

        let nextLink: string | undefined = undefined;
        let hasMore = true;
        let pageCount = 0;

        while (hasMore) {
          if (pageCount >= MAX_TRANSACTION_PAGES) {
            throw new Error(
              `Account transactions pagination exceeded ${MAX_TRANSACTION_PAGES} pages for account ${account.accountId}`
            );
          }
          pageCount++;
          const searchParams = !nextLink
            ? new URLSearchParams({ fromBookingDate, toBookingDate })
            : undefined;

          const response = await accountsApi.getTransactions(
            account.consentId,
            account.accountId,
            searchParams,
            nextLink
          );

          await processTransactions(response.data ?? []);
          nextLink = response.links?.next;
          hasMore = !!nextLink;
        }
        if (modeUsed === "incremental") {
          modeUsed = "full";
        }
      }

      const shouldAdvanceLastTransactionUpdate = shouldAdvanceCursor(
        latestTransactionDateTimeMs,
        account.lastTransactionUpdate
      );

      await prisma.account.update({
        where: { accountId: account.accountId },
        data: {
          lastTransactionSync: new Date(),
          ...(newTransactionsCount > 0 &&
          shouldAdvanceLastTransactionUpdate &&
          latestTransactionDateTimeMs
            ? { lastTransactionUpdate: new Date(latestTransactionDateTimeMs) }
            : {}),
        },
      });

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
      });
      console.debug(
        `Error syncing transactions for account ${account.accountId}:`,
        error
      );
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
  userId: string
) {
  let totalSynced = 0;
  let totalFailed = 0;
  const creditCards: SyncedCreditCard[] = [];

  const creditCardConsents = approvedConsents.filter(consent =>
    hasRequiredPermissions(consent, CREDIT_CARD_PERMISSIONS_REQUIRED)
  );

  for (const consent of creditCardConsents) {
    try {
      const apiCreditCards = await creditCardsApi.getAllCreditCards(
        consent.consentId
      );

      for (const apiCard of apiCreditCards) {
        try {
          await creditCardsApi
            .getCreditCardById(consent.consentId, apiCard.creditCardAccountId)
            .catch(error => {
              logOpenFinanceError(
                `Error fetching credit card details for ID: ${apiCard.creditCardAccountId}`,
                error
              );
              return null;
            });

          const card = await prisma.creditCard.upsert({
            where: { creditCardAccountId: apiCard.creditCardAccountId },
            create: {
              creditCardAccountId: apiCard.creditCardAccountId,
              consentId: consent.consentId,
              userId,
              brandName: apiCard.brandName,
              companyCnpj: apiCard.companyCnpj,
              name: apiCard.name,
              productType: apiCard.productType,
              productAdditionalInfo: apiCard.productAdditionalInfo,
              creditCardNetwork: apiCard.creditCardNetwork,
              networkAdditionalInfo: apiCard.networkAdditionalInfo,
              lastTransactionUpdate: null,
              lastTransactionSync: null,
            },
            update: {
              consentId: consent.consentId,
              brandName: apiCard.brandName,
              companyCnpj: apiCard.companyCnpj,
              name: apiCard.name,
              productType: apiCard.productType,
              productAdditionalInfo: apiCard.productAdditionalInfo,
              creditCardNetwork: apiCard.creditCardNetwork,
              networkAdditionalInfo: apiCard.networkAdditionalInfo,
            },
          });

          creditCards.push({
            creditCardAccountId: card.creditCardAccountId,
            consentId: card.consentId,
            lastTransactionUpdate: card.lastTransactionUpdate,
            lastTransactionSync: card.lastTransactionSync,
            userId: card.userId,
            billIds: [],
          });
          totalSynced++;
        } catch (error) {
          captureSyncStepError(error, "syncCreditCardDetailsForUser.upsert", {
            userId,
            consentId: consent.consentId,
            creditCardAccountId: apiCard.creditCardAccountId,
          });
          console.debug(
            `Error syncing credit card ${apiCard.creditCardAccountId}:`,
            error
          );
          totalFailed++;
        }
      }
    } catch (error) {
      if (isLinkNotFoundError(error)) {
        try {
          const fallbackCards = await syncCreditCardsFromResources(
            consent.consentId,
            userId
          );
          if (fallbackCards.length > 0) {
            creditCards.push(...fallbackCards);
            totalSynced += fallbackCards.length;
          } else {
            totalFailed++;
          }
        } catch (fallbackError) {
          captureSyncStepError(
            fallbackError,
            "syncCreditCardDetailsForUser.resourcesFallback",
            {
              userId,
              consentId: consent.consentId,
            }
          );
          await handlePotentiallyUnhealthyConsent(
            consent,
            fallbackError,
            "fetch de cartoes"
          );
          totalFailed++;
        }
      } else {
        captureSyncStepError(
          error,
          "syncCreditCardDetailsForUser.getAllCreditCards",
          {
            userId,
            consentId: consent.consentId,
          }
        );
        await handlePotentiallyUnhealthyConsent(
          consent,
          error,
          "fetch de cartoes"
        );
        totalFailed++;
      }
    }
  }

  return { synced: totalSynced, failed: totalFailed, creditCards };
}

export async function syncCreditCardBills(creditCards: SyncedCreditCard[]) {
  let synced = 0;
  let failed = 0;
  const newBillIdsByCard = new Map<string, string[]>();

  for (const card of creditCards) {
    try {
      const existingBills = await prisma.creditCardBill.findMany({
        where: { creditCardAccountId: card.creditCardAccountId },
        select: { billId: true },
      });
      const existingBillIds = new Set(existingBills.map(bill => bill.billId));

      const billsResp = await creditCardsApi.getBills(
        card.consentId,
        card.creditCardAccountId
      );

      for (const bill of billsResp) {
        try {
          await prisma.creditCardBill.upsert({
            where: { billId: bill.billId },
            create: {
              billId: bill.billId,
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
            const current =
              newBillIdsByCard.get(card.creditCardAccountId) ?? [];
            if (!current.includes(bill.billId)) {
              current.push(bill.billId);
              newBillIdsByCard.set(card.creditCardAccountId, current);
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
          console.debug(`Error saving bill ${bill.billId}:`, error);
          failed++;
        }
      }
    } catch (error) {
      captureSyncStepError(error, "syncCreditCardBills.fetch", {
        creditCardAccountId: card.creditCardAccountId,
        userId: card.userId,
      });
      console.debug(
        `Error fetching bills for card ${card.creditCardAccountId}:`,
        error
      );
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

  for (const card of creditCards) {
    const queuedBillIds = newBillIdsByCard.get(card.creditCardAccountId) ?? [];
    if (queuedBillIds.length === 0) {
      continue;
    }

    const persistedBills = await prisma.creditCardBill.findMany({
      where: {
        creditCardAccountId: card.creditCardAccountId,
        billId: { in: queuedBillIds },
      },
      select: { billId: true },
    });
    const billIds = Array.from(
      new Set(persistedBills.map(bill => bill.billId))
    );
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
        captureSyncStepError(
          error,
          "reconcileCreditCardBillTransactions.fetchBillTransactions",
          {
            creditCardAccountId: card.creditCardAccountId,
            userId: card.userId,
            billId,
          }
        );
        console.warn(
          `Error fetching bill ${billId} transactions for card ${card.creditCardAccountId}`,
          error
        );
      }
    }

    if (candidates.length === 0) {
      continue;
    }

    const result = await reconcileCreditCardBillIds(
      {
        creditCardAccountId: card.creditCardAccountId,
        userId: card.userId,
        billIds,
      },
      candidates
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
                where: { identificationNumber: apiLimit.identificationNumber },
                create: {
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
              console.debug(
                `Error saving limits batch for card ${card.creditCardAccountId}:`,
                error
              );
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
          logOpenFinanceError(
            `Error fetching limits for card ${card.creditCardAccountId}`,
            error
          );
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

async function fetchBillTransactions(card: SyncedCreditCard) {
  const billTransactions: ApiCreditCardTransaction[] = [];
  for (const billId of card.billIds) {
    try {
      const txs = await creditCardsApi.getBillTransactions(
        card.consentId,
        card.creditCardAccountId,
        billId
      );
      billTransactions.push(...txs);
    } catch (error) {
      captureSyncStepError(error, "fetchBillTransactions.fetch", {
        creditCardAccountId: card.creditCardAccountId,
        userId: card.userId,
        consentId: card.consentId,
        billId,
      });
      console.warn(
        `Error fetching bill ${billId} transactions for card ${card.creditCardAccountId}`,
        error
      );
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
  const modes: Record<string, string> = {};
  const fallbacks: Record<string, string> = {};
  let observedMode: SyncMode | null = null;

  const cardsMissingBills = creditCards.filter(
    card => card.billIds.length === 0
  );
  if (cardsMissingBills.length > 0) {
    const billRows = await prisma.creditCardBill.findMany({
      where: {
        creditCardAccountId: {
          in: cardsMissingBills.map(card => card.creditCardAccountId),
        },
      },
      select: { creditCardAccountId: true, billId: true },
    });
    const billIdsByCard = new Map<string, string[]>();
    for (const bill of billRows) {
      const existing = billIdsByCard.get(bill.creditCardAccountId) ?? [];
      existing.push(bill.billId);
      billIdsByCard.set(bill.creditCardAccountId, existing);
    }
    for (const card of cardsMissingBills) {
      card.billIds = billIdsByCard.get(card.creditCardAccountId) ?? [];
    }
  }

  for (const card of creditCards) {
    try {
      const fresh = isFresh(card.lastTransactionSync, freshnessDays);
      let modeUsed: string = fresh ? "incremental" : "full";
      let latestTransactionDateTimeMs = 0;
      let newTransactionsCount = 0;
      let reconciledBillIds = 0;
      let reconciledBillPlaceholders = 0;

      const processTransactions = async (
        transactions: ApiCreditCardTransaction[]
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
        if (transactionIds.length > 0) {
          const existing = await prisma.creditCardTransaction.findMany({
            where: { transactionId: { in: transactionIds } },
            select: { transactionId: true },
          });
          const existingIds = new Set(existing.map(e => e.transactionId));
          newTransactionsCount += transactionIds.filter(
            id => !existingIds.has(id)
          ).length;
        }

        for (const apiTransaction of transactions) {
          if (
            !apiTransaction.amount ||
            apiTransaction.amount.amount === undefined
          ) {
            console.warn(
              `Skipping credit card transaction ${apiTransaction.transactionId} for card ${card.creditCardAccountId}: missing amount`
            );
            continue;
          }

          const billIdExists =
            !!apiTransaction.billId &&
            card.billIds.includes(apiTransaction.billId);
          const baseData = {
            creditCardAccountId: card.creditCardAccountId,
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
            userId: card.userId,
            feeType:
              apiTransaction.feeType as CreditCardTransactionFeeType | null,
            otherCreditsType:
              apiTransaction.otherCreditsType as CreditCardTransactionOtherCreditsType | null,
            paymentType:
              apiTransaction.paymentType as CreditCardTransactionPaymentType | null,
            transactionType: apiTransaction.transactionType
              ? (apiTransaction.transactionType as CreditCardTransactionTransactionType)
              : CreditCardTransactionTransactionType.OUTROS,
          };
          const createData = {
            ...baseData,
            billId: billIdExists ? apiTransaction.billId : null,
            billIdPlaceholder: apiTransaction.billId ?? null,
          };
          const updateData = {
            ...baseData,
            ...(billIdExists ? { billId: apiTransaction.billId } : {}),
            ...(apiTransaction.billId
              ? { billIdPlaceholder: apiTransaction.billId }
              : {}),
          };

          await prisma.creditCardTransaction.upsert({
            where: { transactionId: apiTransaction.transactionId },
            create: {
              transactionId: apiTransaction.transactionId,
              ...createData,
            },
            update: updateData,
          });

          synced++;
        }
      };

      if (fresh) {
        try {
          const response = await creditCardsApi.getCurrentTransactions(
            card.consentId,
            card.creditCardAccountId
          );
          const currentTransactions = response.data ?? [];
          if (currentTransactions.length === 0 && card.billIds.length > 0) {
            const billTransactions = await fetchBillTransactions(card);
            if (billTransactions.length > 0) {
              await processTransactions(billTransactions);
              modeUsed = "incremental_bills";
              fallbacks[card.creditCardAccountId] =
                "current_empty_bills_fallback";
            }
          } else if (currentTransactions.length > 0) {
            await processTransactions(currentTransactions);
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
            `transactions-current failed for card ${card.creditCardAccountId}, trying bills/full`,
            error
          );
        }
      }

      if (
        !fresh ||
        latestTransactionDateTimeMs === 0 ||
        fallbacks[card.creditCardAccountId] === "current_error"
      ) {
        // Try bills first when coming from incremental path
        if (
          fresh &&
          latestTransactionDateTimeMs === 0 &&
          card.billIds.length > 0
        ) {
          const billTransactions = await fetchBillTransactions(card);
          if (billTransactions.length > 0) {
            await processTransactions(billTransactions);
            modeUsed = "incremental_bills";
            fallbacks[card.creditCardAccountId] =
              "current_error_bills_fallback";
          }
        }

        if (latestTransactionDateTimeMs === 0) {
          modeUsed = fresh ? "fallback_full" : "full";
          const fromDate =
            card.lastTransactionUpdate || subMonths(new Date(), 12);
          const toDate = new Date();
          const fromBookingDate = format(fromDate, "yyyy-MM-dd");
          const toBookingDate = format(toDate, "yyyy-MM-dd");

          let nextLink: string | undefined = undefined;
          let hasMore = true;
          let pageCount = 0;

          while (hasMore) {
            if (pageCount >= MAX_TRANSACTION_PAGES) {
              throw new Error(
                `Credit card transactions pagination exceeded ${MAX_TRANSACTION_PAGES} pages for card ${card.creditCardAccountId}`
              );
            }
            pageCount++;
            const searchParams = !nextLink
              ? new URLSearchParams({ fromBookingDate, toBookingDate })
              : undefined;

            const response = await creditCardsApi.getAllTransactions(
              card.consentId,
              card.creditCardAccountId,
              searchParams,
              nextLink
            );

            await processTransactions(response.data ?? []);
            nextLink = response.links?.next;
            hasMore = !!nextLink;
          }
        }
      }

      const shouldAdvanceLastTransactionUpdate = shouldAdvanceCursor(
        latestTransactionDateTimeMs,
        card.lastTransactionUpdate
      );

      await prisma.creditCard.update({
        where: { creditCardAccountId: card.creditCardAccountId },
        data: {
          lastTransactionSync: new Date(),
          ...(newTransactionsCount > 0 &&
          shouldAdvanceLastTransactionUpdate &&
          latestTransactionDateTimeMs
            ? { lastTransactionUpdate: new Date(latestTransactionDateTimeMs) }
            : {}),
        },
      });

      const placeholderCandidates = await prisma.creditCardTransaction.findMany(
        {
          where: {
            creditCardAccountId: card.creditCardAccountId,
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
          }))
        );
        reconciledBillIds += placeholderResult.billIdUpdated;
        reconciledBillPlaceholders +=
          placeholderResult.billIdPlaceholderUpdated;
      }

      if (reconciledBillIds > 0 || reconciledBillPlaceholders > 0) {
        logBillIdReconciliation({
          event: "billId_reconciliation",
          source: "card_transactions",
          creditCardAccountId: card.creditCardAccountId,
          reconciledBillIds,
          reconciledBillPlaceholders,
        });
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
      });
      console.debug(
        `Error syncing credit card transactions for account ${card.creditCardAccountId}:`,
        error
      );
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
