import { prisma } from "@/lib/prisma";
import {
  getConsentList,
  Consent as ApiConsent,
  accountsApi,
  creditCardsApi,
  Transaction as ApiAccountTransaction,
  CreditCardTransaction as ApiCreditCardTransaction,
} from "@/open-finance/api";
import { logOpenFinanceError } from "@/open-finance/helper";
import { serializeConsent } from "@/lib/serializers";
import { isAfter, subMonths, format } from "date-fns";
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
import { getLatestTransactionTimestampMs, shouldAdvanceCursor } from "@/lib/sync-cursor";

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

function hasRequiredPermissions(consent: ApiConsent, required: readonly string[]) {
  const consentPerms = consent.permissions ?? [];
  return required.every(permission => consentPerms.includes(permission));
}

async function handlePotentiallyUnhealthyConsent(
  consent: { consentId: string; status: ConsentStatus | null },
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
    console.warn(`Consent ${consent.consentId} set to REJECTED due to error at ${stage}`);
  }
}

export async function syncConsentsForUser(cpf: string, userId: string) {
  let apiConsents: ApiConsent[] = [];
  apiConsents = await getConsentList(cpf);

  const results = await Promise.all(
    apiConsents
      .filter(consent => {
        if (!consent.statusUpdateDateTime) return false;
        return isAfter(new Date(consent.statusUpdateDateTime), new Date("2025-07-15"));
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
          isAfter(existingConsent.statusUpdateDateTime, new Date(apiConsent.statusUpdateDateTime))
        ) {
          return serializeConsent(existingConsent as any);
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

  const synced = results.filter(Boolean).length;
  return { synced, failed: apiConsents.length - synced, consents: results.filter(Boolean) };
}

export async function syncAccountsForUser(approvedConsents: ApiConsent[], userId: string) {
  let totalSynced = 0;
  let totalFailed = 0;
  const allAccounts: SyncedAccount[] = [];

  const accountConsents = approvedConsents.filter(consent =>
    hasRequiredPermissions(consent, ACCOUNT_PERMISSIONS_REQUIRED)
  );

  for (const consent of accountConsents) {
    try {
      const apiAccounts = await accountsApi.getAllAccounts(consent.consentId);

      for (const apiAccount of apiAccounts) {
        try {
          const [accountDetails, balance] = await Promise.all([
            accountsApi
              .getAccountById(consent.consentId, apiAccount.accountId)
              .catch(error => {
                logOpenFinanceError(
                  `Error fetching account details for ID: ${apiAccount.accountId}`,
                  error
                );
                return null;
              }),
            accountsApi
              .getBalance(consent.consentId, apiAccount.accountId)
              .catch(error => {
                logOpenFinanceError(
                  `Error fetching balance for ID: ${apiAccount.accountId}`,
                  error
                );
                return null;
              }),
          ]);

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
            availableAmount: parseFloat(balance?.availableAmount?.amount ?? "0"),
            availableAmountCurrency: balance?.availableAmount?.currency ?? "BRL",
            blockedAmount: parseFloat(balance?.blockedAmount?.amount ?? "0"),
            blockedAmountCurrency: balance?.blockedAmount?.currency ?? "BRL",
            automaticallyInvestedAmount: parseFloat(
              balance?.automaticallyInvestedAmount?.amount ?? "0"
            ),
            automaticallyInvestedAmountCurrency:
              balance?.automaticallyInvestedAmount?.currency ?? "BRL",
            balanceUpdateDateTime: balance?.updateDateTime ? new Date(balance.updateDateTime) : null,
          };

          const account = await prisma.account.upsert({
            where: { accountId: apiAccount.accountId },
            create: {
              accountId: apiAccount.accountId,
              consentId: consent.consentId,
              userId,
              ...data,
            },
            update: data,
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
          console.error(`Error syncing account ${apiAccount.accountId}:`, error);
          totalFailed++;
        }
      }
    } catch (error) {
      await handlePotentiallyUnhealthyConsent(consent, error, "fetch de contas");
      totalFailed++;
    }
  }

  return { synced: totalSynced, failed: totalFailed, accounts: allAccounts };
}

export async function syncAccountTransactions(
  accounts: SyncedAccount[],
  mode: SyncMode
) {
  let totalSynced = 0;
  let totalFailed = 0;

  for (const account of accounts) {
    try {
      const full = mode === SyncMode.FULL || !account.lastTransactionUpdate;
      const fromDate = full
        ? subMonths(new Date(), 12)
        : account.lastTransactionUpdate || subMonths(new Date(), 12);
      const toDate = new Date();
      const fromBookingDate = format(fromDate, "yyyy-MM-dd");
      const toBookingDate = format(toDate, "yyyy-MM-dd");

      let allTransactions: ApiAccountTransaction[] = [];
      let nextLink: string | undefined = undefined;
      let hasMore = true;

      while (hasMore) {
        const searchParams = !nextLink
          ? new URLSearchParams({ fromBookingDate, toBookingDate })
          : undefined;

        const response = await accountsApi.getTransactions(
          account.consentId,
          account.accountId,
          searchParams,
          nextLink
        );

        allTransactions = allTransactions.concat(response.data);
        nextLink = response.links?.next;
        hasMore = !!nextLink;
      }

      const latestTransactionDateTimeMs = getLatestTransactionTimestampMs(allTransactions);
      const transactionIds = allTransactions.map(t => t.transactionId);
      let newTransactionsCount = 0;
      if (transactionIds.length > 0) {
        const existing = await prisma.transaction.findMany({
          where: { transactionId: { in: transactionIds } },
          select: { transactionId: true },
        });
        const existingIds = new Set(existing.map(e => e.transactionId));
        newTransactionsCount = transactionIds.filter(id => !existingIds.has(id)).length;
      }

      for (const apiTransaction of allTransactions) {
        const data = {
          accountId: account.accountId,
          completedAuthorisedPaymentType: apiTransaction.completedAuthorisedPaymentType,
          creditDebitType: apiTransaction.creditDebitType,
          transactionName: apiTransaction.transactionName,
          type: apiTransaction.type,
          amount: parseFloat(apiTransaction.transactionAmount.amount),
          currency: apiTransaction.transactionAmount.currency,
          transactionDateTime: new Date(apiTransaction.transactionDateTime),
          partieCnpjCpf: apiTransaction.partieCnpjCpf || null,
          partiePersonType: (apiTransaction.partiePersonType ?? null) as TransactionPersonType | null,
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

      const shouldAdvanceLastTransactionUpdate = shouldAdvanceCursor(
        latestTransactionDateTimeMs,
        account.lastTransactionUpdate
      );

      await prisma.account.update({
        where: { accountId: account.accountId },
        data: {
          lastTransactionSync: new Date(),
          ...(newTransactionsCount > 0 && shouldAdvanceLastTransactionUpdate
            ? { lastTransactionUpdate: new Date(latestTransactionDateTimeMs) }
            : {}),
        },
      });
    } catch (error) {
      console.error(`Error syncing transactions for account ${account.accountId}:`, error);
      totalFailed++;
    }
  }

  return { synced: totalSynced, failed: totalFailed };
}

export async function syncCreditCardsForUser(approvedConsents: ApiConsent[], userId: string) {
  let totalSynced = 0;
  let totalFailed = 0;
  const creditCards: SyncedCreditCard[] = [];

  const creditCardConsents = approvedConsents.filter(consent =>
    hasRequiredPermissions(consent, CREDIT_CARD_PERMISSIONS_REQUIRED)
  );

  for (const consent of creditCardConsents) {
    try {
      const apiCreditCards = await creditCardsApi.getAllCreditCards(consent.consentId);

      for (const apiCard of apiCreditCards) {
        try {
          const details = await creditCardsApi.getCreditCardById(
            consent.consentId,
            apiCard.creditCardAccountId
          );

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
              brandName: apiCard.brandName,
              companyCnpj: apiCard.companyCnpj,
              name: apiCard.name,
              productType: apiCard.productType,
              productAdditionalInfo: apiCard.productAdditionalInfo,
              creditCardNetwork: apiCard.creditCardNetwork,
              networkAdditionalInfo: apiCard.networkAdditionalInfo,
            },
          });

          const bills = details?.bills || [];
          creditCards.push({
            creditCardAccountId: card.creditCardAccountId,
            consentId: card.consentId,
            lastTransactionUpdate: card.lastTransactionUpdate,
            lastTransactionSync: card.lastTransactionSync,
            userId: card.userId,
            billIds: bills.map(b => b.billId),
          });
          totalSynced++;
        } catch (error) {
          console.error(`Error syncing credit card ${apiCard.creditCardAccountId}:`, error);
          totalFailed++;
        }
      }
    } catch (error) {
      await handlePotentiallyUnhealthyConsent(consent, error, "fetch de cartoes");
      totalFailed++;
    }
  }

  return { synced: totalSynced, failed: totalFailed, creditCards };
}

export async function syncCreditCardBills(creditCards: SyncedCreditCard[]) {
  let synced = 0;
  let failed = 0;

  for (const card of creditCards) {
    try {
      const billsResp = await creditCardsApi.getBills(card.consentId, card.creditCardAccountId);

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
          synced++;
        } catch (error) {
          console.error(`Error saving bill ${bill.billId}:`, error);
          failed++;
        }
      }
    } catch (error) {
      console.error(`Error fetching bills for card ${card.creditCardAccountId}:`, error);
      failed++;
    }
  }

  return { synced, failed };
}

export async function syncCreditCardTransactions(
  creditCards: SyncedCreditCard[],
  mode: SyncMode
) {
  let synced = 0;
  let failed = 0;

  for (const card of creditCards) {
    try {
      const full = mode === SyncMode.FULL || !card.lastTransactionUpdate;
      const fromDate = full
        ? subMonths(new Date(), 12)
        : card.lastTransactionUpdate || subMonths(new Date(), 12);
      const toDate = new Date();
      const fromBookingDate = format(fromDate, "yyyy-MM-dd");
      const toBookingDate = format(toDate, "yyyy-MM-dd");

      let allTransactions: ApiCreditCardTransaction[] = [];
      let nextLink: string | undefined = undefined;
      let hasMore = true;

      while (hasMore) {
        const searchParams = !nextLink
          ? new URLSearchParams({ fromBookingDate, toBookingDate })
          : undefined;

        const response = await creditCardsApi.getAllTransactions(
          card.consentId,
          card.creditCardAccountId,
          searchParams,
          nextLink
        );

        allTransactions = allTransactions.concat(response.data);
        nextLink = response.links?.next;
        hasMore = !!nextLink;
      }

      const latestTransactionDateTimeMs = getLatestTransactionTimestampMs(allTransactions);
      const transactionIds = allTransactions.map(t => t.transactionId);
      let newTransactionsCount = 0;
      if (transactionIds.length > 0) {
        const existing = await prisma.creditCardTransaction.findMany({
          where: { transactionId: { in: transactionIds } },
          select: { transactionId: true },
        });
        const existingIds = new Set(existing.map(e => e.transactionId));
        newTransactionsCount = transactionIds.filter(id => !existingIds.has(id)).length;
      }

      for (const apiTransaction of allTransactions) {
        const data = {
          creditCardAccountId: card.creditCardAccountId,
          brandName: apiTransaction.brandName,
          companyCnpj: apiTransaction.companyCnpj,
          transactionName: apiTransaction.transactionName,
          amount: parseFloat(apiTransaction.transactionAmount.amount),
          currency: apiTransaction.transactionAmount.currency,
          transactionDateTime: new Date(apiTransaction.transactionDateTime),
          creditDebitType: apiTransaction.creditDebitType as CreditCardTransactionCreditDebitType,
          billId: apiTransaction.billId ?? null,
          userId: card.userId,
          feeType: apiTransaction.feeType as CreditCardTransactionFeeType | null,
          otherCreditsType: apiTransaction.otherCreditsType as CreditCardTransactionOtherCreditsType | null,
          paymentType: apiTransaction.paymentType as CreditCardTransactionPaymentType | null,
          transactionType: apiTransaction.transactionType as CreditCardTransactionTransactionType | null,
        };

        await prisma.creditCardTransaction.upsert({
          where: { transactionId: apiTransaction.transactionId },
          create: {
            transactionId: apiTransaction.transactionId,
            ...data,
          },
          update: data,
        });

        synced++;
      }

      const shouldAdvanceLastTransactionUpdate = shouldAdvanceCursor(
        latestTransactionDateTimeMs,
        card.lastTransactionUpdate
      );

      await prisma.creditCard.update({
        where: { creditCardAccountId: card.creditCardAccountId },
        data: {
          lastTransactionSync: new Date(),
          ...(newTransactionsCount > 0 && shouldAdvanceLastTransactionUpdate
            ? { lastTransactionUpdate: new Date(latestTransactionDateTimeMs) }
            : {}),
        },
      });
    } catch (error) {
      console.error(
        `Error syncing credit card transactions for account ${card.creditCardAccountId}:`,
        error
      );
      failed++;
    }
  }

  return { synced, failed };
}
