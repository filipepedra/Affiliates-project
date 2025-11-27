#!/usr/bin/env tsx
/**
 * Script to synchronize all user financial data from the command line
 * Replicates the sync flow from the dashboard homepage (/)
 *
 * Usage:
 *   npm run sync:user <user-id-or-email>
 *   npm run sync:user -- <user-id-or-email> --skip-unified
 *
 * Arguments:
 *   user-id-or-email     User ID or email (required)
 *   --skip-unified       Skip unified transaction sync
 *   --skip-categorize    Skip categorization trigger
 */

// CRITICAL: Load env vars FIRST - this MUST be the first import
import "./load-env";

// Now import everything else
import axios from "axios";
import { prisma } from "@/lib/prisma";
import {
  getConsentList,
  Consent as ApiConsent,
  accountsApi,
  creditCardsApi,
  revokeConsent,
  Transaction as ApiAccountTransaction,
  CreditCardTransaction as ApiCreditCardTransaction,
} from "@/open-finance/api";
import { isAfter, subMonths, format } from "date-fns";
import { logOpenFinanceError } from "@/open-finance/helper";
import { syncNewUnifiedTransactionsWithoutCategories } from "@/lib/sync-new-unified-transactions";
import { getLatestTransactionTimestampMs, shouldAdvanceCursor } from "@/lib/sync-cursor";
import { inngest } from "@/inngest/client";
import {
  Consent as PrismaConsent,
  ConsentStatus,
  CreditCardTransactionCreditDebitType,
  CreditCardTransactionFeeType,
  CreditCardTransactionOtherCreditsType,
  CreditCardTransactionPaymentType,
  CreditCardTransactionTransactionType,
  TransactionPersonType,
} from "@prisma/client";

// Validate required environment variables
function validateEnvironment() {
  const required = [
    "NEXT_PUBLIC_CELCOIN_API_URL",
    "NEXT_PUBLIC_CELCOIN_API_URL_CONSENT",
    "CELCOIN_RP_CLIENT_ID",
    "CELCOIN_RP_CLIENT_SECRET",
  ];

const missing = required.filter(key => !process.env[key]);

  if (missing.length > 0) {
    console.error("❌ Erro: Variáveis de ambiente faltando:");
    missing.forEach(key => console.error(`   - ${key}`));
    console.error("\n💡 Verifique seu arquivo .env\n");
    process.exit(1);
  }
}

validateEnvironment();

const OPEN_FINANCE_REFRESH_ERROR_CODE = "FALHA_FLUXO_REFRESH_TOKEN";

function extractOpenFinanceErrors(error: unknown) {
  if (!axios.isAxiosError(error)) {
    return [];
  }

  const data = error.response?.data;
  const candidates = [
    data?.errors,
    data?.message?.errors,
    data?.data?.errors,
  ];

  const extracted: unknown[] = [];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      extracted.push(...candidate);
    }
  }

  return extracted.filter(
    (candidate): candidate is { code?: string } =>
      typeof candidate === "object" && candidate !== null
  );
}

function isRefreshTokenFlowError(error: unknown) {
  return extractOpenFinanceErrors(error).some(
    err => err.code === OPEN_FINANCE_REFRESH_ERROR_CODE
  );
}

async function handlePotentiallyUnhealthyConsent(
  consent: PrismaConsent,
  error: unknown,
  context: string
): Promise<boolean> {
  if (!isRefreshTokenFlowError(error)) {
    return false;
  }

  const label =
    consent.organizationName ||
    consent.clientId ||
    consent.consentId ||
    "consent";

  console.log(
    `  ⚠️ Consentimento ${label} (${consent.consentId}) está com fluxo de refresh token inválido durante ${context}.`
  );

  try {
    await revokeConsent(consent.consentId);
    console.log(
      `    📨 Consentimento ${label} revogado na API do Open Finance.`
    );
  } catch (revokeError) {
    console.error(
      `    ❌ Falha ao revogar consentimento ${consent.consentId} via API:`,
      revokeError
    );
  }

  try {
    await prisma.consent.update({
      where: { consentId: consent.consentId },
      data: {
        status: ConsentStatus.REJECTED,
        statusUpdateDateTime: new Date(),
      },
    });
    console.log(`    🗄️ Consentimento atualizado para REJECTED no banco de dados`);
  } catch (updateError) {
    console.error(
      `    ❌ Não foi possível atualizar status do consentimento ${consent.consentId}:`,
      updateError
    );
  }

  return true;
}

type SyncedAccount = {
  accountId: string;
  consentId: string;
  lastTransactionUpdate: Date | null;
  lastTransactionSync: Date | null;
  userId: string;
};

type SyncedCreditCard = {
  creditCardAccountId: string;
  consentId: string;
  lastTransactionUpdate: Date | null;
  lastTransactionSync: Date | null;
  userId: string;
  billIds: string[];
};

interface SyncStats {
  consents: { synced: number; failed: number };
  accounts: { synced: number; failed: number };
  accountTransactions: { synced: number; failed: number };
  creditCards: { synced: number; failed: number };
  creditCardBills: { synced: number; failed: number };
  creditCardTransactions: { synced: number; failed: number };
  unifiedTransactions: { synced: number; categorizing: number };
}

/**
 * Sync consents for a user
 */
async function syncConsents(
  cpf: string,
  userId: string
): Promise<{ synced: number; failed: number }> {
  console.log(`\n📱 [1/6] Sincronizando conexões...`);

  let apiConsents: ApiConsent[] = [];
  try {
    apiConsents = await getConsentList(cpf);
  } catch (error) {
    logOpenFinanceError("Error fetching consents from API", error);
    throw new Error("Error fetching consents from Open Finance API");
  }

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
        try {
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

          const shouldKeepRejected =
            existingConsent?.status === ConsentStatus.REJECTED;

          await prisma.consent.upsert({
            where: { consentId: apiConsent.id },
            create: {
              userId: userId,
              consentId: apiConsent.id,
              consentIdUrn: apiConsent.consentId,
              createdAt: new Date(apiConsent.creationDateTime),
              status: apiConsent.status,
              statusUpdateDateTime: new Date(apiConsent.statusUpdateDateTime),
              ...baseData,
            },
            update: {
              ...baseData,
              status: shouldKeepRejected
                ? ConsentStatus.REJECTED
                : apiConsent.status,
              statusUpdateDateTime: shouldKeepRejected
                ? existingConsent?.statusUpdateDateTime ??
                  new Date(apiConsent.statusUpdateDateTime)
                : new Date(apiConsent.statusUpdateDateTime),
            },
          });

          return true;
        } catch (error) {
          console.error(
            `  ❌ Error processing consent ${apiConsent.id}:`,
            error
          );
          return null;
        }
      })
  );

  const synced = results.filter(r => r !== null).length;
  const failed = results.filter(r => r === null).length;

  console.log(`  ✅ ${synced} conexão(ões) sincronizada(s)`);
  if (failed > 0) console.log(`  ⚠️  ${failed} falhou(aram)`);

  return { synced, failed };
}

/**
 * Sync accounts for approved consents
 */
async function syncAccounts(
  consents: PrismaConsent[],
  userId: string
): Promise<{
  synced: number;
  failed: number;
  accounts: SyncedAccount[];
}> {
  console.log(`\n🏦 [2/6] Sincronizando contas...`);

  const approvedConsents = consents.filter(
    c => c.status === ConsentStatus.AUTHORISED
  );

  if (approvedConsents.length === 0) {
    console.log(`  ⚠️  Nenhuma conexão autorizada encontrada`);
    return { synced: 0, failed: 0, accounts: [] };
  }

  let totalSynced = 0;
  let totalFailed = 0;
  const allAccounts: SyncedAccount[] = [];

  for (const consent of approvedConsents) {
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
          };

          const account = await prisma.account.upsert({
            where: { accountId: apiAccount.accountId },
            create: {
              accountId: apiAccount.accountId,
              consentId: consent.consentId,
              userId,
              ...data,
            },
            update: {
              ...data,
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
          console.error(
            `  ❌ Error syncing account ${apiAccount.accountId}:`,
            error
          );
          totalFailed++;
        }
      }
    } catch (error) {
      await handlePotentiallyUnhealthyConsent(
        consent,
        error,
        "fetch de contas"
      );
      console.error(
        `  ❌ Error fetching accounts for consent ${consent.consentId}:`,
        error
      );
      totalFailed++;
    }
  }

  console.log(`  ✅ ${totalSynced} conta(s) sincronizada(s)`);
  if (totalFailed > 0) console.log(`  ⚠️  ${totalFailed} falhou(aram)`);

  return { synced: totalSynced, failed: totalFailed, accounts: allAccounts };
}

/**
 * Sync transactions for accounts
 */
async function syncAccountTransactions(
  accounts: SyncedAccount[]
): Promise<{ synced: number; failed: number }> {
  console.log(`\n💳 [3/6] Sincronizando transações de contas...`);

  let totalSynced = 0;
  let totalFailed = 0;

  for (const account of accounts) {
    try {
      // Determine date range (1 year if never synced, or from last update)
      const fromDate = account.lastTransactionUpdate
        ? new Date(account.lastTransactionUpdate)
        : subMonths(new Date(), 12);

      const toDate = new Date();

      const fromBookingDate = format(fromDate, "yyyy-MM-dd");
      const toBookingDate = format(toDate, "yyyy-MM-dd");

      let allTransactions: ApiAccountTransaction[] = [];
      let nextLink: string | undefined = undefined;
      let hasMore = true;

      // Paginate through all transactions
      while (hasMore) {
        const searchParams = !nextLink
          ? new URLSearchParams({
              fromBookingDate,
              toBookingDate,
            })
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

      const latestTransactionDateTimeMs = getLatestTransactionTimestampMs(
        allTransactions
      );

      const transactionIds = allTransactions.map(t => t.transactionId);
      let newTransactionsCount = 0;
      if (transactionIds.length > 0) {
        const existing = await prisma.transaction.findMany({
          where: { transactionId: { in: transactionIds } },
          select: { transactionId: true },
        });
        const existingIds = new Set(existing.map(e => e.transactionId));
        newTransactionsCount = transactionIds.filter(
          id => !existingIds.has(id)
        ).length;
      }

      // Save transactions to database
      for (const apiTransaction of allTransactions) {
        try {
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
        } catch (error) {
          console.error(
            `  ❌ Error syncing transaction ${apiTransaction.transactionId}:`,
            error
          );
          totalFailed++;
        }
      }

      const shouldAdvanceLastTransactionUpdate = shouldAdvanceCursor(
        latestTransactionDateTimeMs,
        account.lastTransactionUpdate
      );

      // Update last transaction sync time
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
      console.error(
        `  ❌ Error syncing transactions for account ${account.accountId}:`,
        error
      );
      totalFailed++;
    }
  }

  console.log(`  ✅ ${totalSynced} transação(ões) sincronizada(s)`);
  if (totalFailed > 0) console.log(`  ⚠️  ${totalFailed} falhou(aram)`);

  return { synced: totalSynced, failed: totalFailed };
}

/**
 * Sync credit cards for approved consents
 */
async function syncCreditCards(
  consents: PrismaConsent[],
  userId: string
): Promise<{
  synced: number;
  failed: number;
  creditCards: SyncedCreditCard[];
}> {
  console.log(`\n💳 [4/6] Sincronizando cartões de crédito...`);

  const approvedConsents = consents.filter(
    c => c.status === ConsentStatus.AUTHORISED
  );

  if (approvedConsents.length === 0) {
    console.log(`  ⚠️  Nenhuma conexão autorizada encontrada`);
    return { synced: 0, failed: 0, creditCards: [] };
  }

  let totalSynced = 0;
  let totalFailed = 0;
  const allCreditCards: SyncedCreditCard[] = [];

  for (const consent of approvedConsents) {
    try {
      const apiCreditCards = await creditCardsApi.getAllCreditCards(
        consent.consentId
      );

      for (const apiCreditCard of apiCreditCards) {
        try {
          const creditCardDetails = await creditCardsApi
            .getCreditCardById(
              consent.consentId,
              apiCreditCard.creditCardAccountId
            )
            .catch(error => {
              logOpenFinanceError(
                `Error fetching credit card details for ID: ${apiCreditCard.creditCardAccountId}`,
                error
              );
              return null;
            });

          const data = {
            brandName: apiCreditCard.brandName,
            companyCnpj: apiCreditCard.companyCnpj,
            name: apiCreditCard.name,
            productType: apiCreditCard.productType,
            productAdditionalInfo: apiCreditCard.productAdditionalInfo ?? null,
            creditCardNetwork: apiCreditCard.creditCardNetwork,
            networkAdditionalInfo: apiCreditCard.networkAdditionalInfo ?? null,
          };

          const creditCard = await prisma.creditCard.upsert({
            where: { creditCardAccountId: apiCreditCard.creditCardAccountId },
            create: {
              creditCardAccountId: apiCreditCard.creditCardAccountId,
              consentId: consent.consentId,
              userId,
              ...data,
            },
            update: data,
          });

          if (creditCardDetails?.paymentMethod) {
            const apiIdentificationNumbers = new Set(
              creditCardDetails.paymentMethod.map(
                method => method.identificationNumber
              )
            );

            await Promise.all(
              creditCardDetails.paymentMethod.map(method =>
                prisma.paymentMethod.upsert({
                  where: { identificationNumber: method.identificationNumber },
                  create: {
                    identificationNumber: method.identificationNumber,
                    isMultipleCreditCard: method.isMultipleCreditCard,
                    creditCardId: creditCard.creditCardAccountId,
                  },
                  update: {
                    isMultipleCreditCard: method.isMultipleCreditCard,
                    creditCardId: creditCard.creditCardAccountId,
                  },
                })
              )
            );

            await prisma.paymentMethod.deleteMany({
              where: {
                creditCardId: creditCard.creditCardAccountId,
                identificationNumber: {
                  notIn: Array.from(apiIdentificationNumbers),
                },
              },
            });
          }

          const existingBills = await prisma.creditCardBill.findMany({
            where: { creditCardAccountId: creditCard.creditCardAccountId },
            select: { billId: true },
          });

          allCreditCards.push({
            creditCardAccountId: creditCard.creditCardAccountId,
            consentId: creditCard.consentId,
            lastTransactionUpdate: creditCard.lastTransactionUpdate,
            lastTransactionSync: creditCard.lastTransactionSync,
            userId: creditCard.userId,
            billIds: existingBills.map(bill => bill.billId),
          });
          totalSynced++;
        } catch (error) {
          console.error(
            `  ❌ Error syncing credit card ${apiCreditCard.creditCardAccountId}:`,
            error
          );
          totalFailed++;
        }
      }
    } catch (error) {
      await handlePotentiallyUnhealthyConsent(
        consent,
        error,
        "fetch de cartões"
      );
      console.error(
        `  ❌ Error fetching credit cards for consent ${consent.consentId}:`,
        error
      );
      totalFailed++;
    }
  }

  console.log(`  ✅ ${totalSynced} cartão(ões) sincronizado(s)`);
  if (totalFailed > 0) console.log(`  ⚠️  ${totalFailed} falhou(aram)`);

  return {
    synced: totalSynced,
    failed: totalFailed,
    creditCards: allCreditCards,
  };
}

/**
 * Sync credit card bills
 */
async function syncCreditCardBills(
  creditCards: SyncedCreditCard[]
): Promise<{ synced: number; failed: number }> {
  console.log(`\n📄 [4.5/6] Sincronizando faturas de cartão...`);

  let totalSynced = 0;
  let totalFailed = 0;

  for (const creditCard of creditCards) {
    try {
      const apiBills = await creditCardsApi.getBills(
        creditCard.consentId,
        creditCard.creditCardAccountId
      );

      for (const apiBill of apiBills) {
        try {
          const data = {
            billId: apiBill.billId,
            dueDate: new Date(`${apiBill.dueDate}T00:00:00`),
            billTotalAmount:
              Math.round(parseFloat(apiBill.billTotalAmount.amount) * 100) /
              100,
            billTotalAmountCurrency: apiBill.billTotalAmount.currency,
            billMinimumAmount:
              Math.round(parseFloat(apiBill.billMinimumAmount.amount) * 100) /
              100,
            billMinimumAmountCurrency: apiBill.billMinimumAmount.currency,
            isInstalment: apiBill.isInstalment,
          };

          await prisma.creditCardBill.upsert({
            where: { billId: apiBill.billId },
            create: {
              creditCard: {
                connect: {
                  creditCardAccountId: creditCard.creditCardAccountId,
                },
              },
              ...data,
            },
            update: data,
          });

          if (!creditCard.billIds.includes(apiBill.billId)) {
            creditCard.billIds.push(apiBill.billId);
          }

          totalSynced++;
        } catch (error) {
          console.error(
            `  ❌ Error syncing bill for ${creditCard.creditCardAccountId}:`,
            error
          );
          totalFailed++;
        }
      }
    } catch (error) {
      console.error(
        `  ❌ Error fetching bills for credit card ${creditCard.creditCardAccountId}:`,
        error
      );
      totalFailed++;
    }
  }

  console.log(`  ✅ ${totalSynced} fatura(s) sincronizada(s)`);
  if (totalFailed > 0) console.log(`  ⚠️  ${totalFailed} falhou(aram)`);

  return { synced: totalSynced, failed: totalFailed };
}

/**
 * Sync credit card transactions
 */
async function syncCreditCardTransactions(
  creditCards: SyncedCreditCard[]
): Promise<{ synced: number; failed: number }> {
  console.log(`\n💳 [5/6] Sincronizando transações de cartão...`);

  let totalSynced = 0;
  let totalFailed = 0;

  for (const creditCard of creditCards) {
    try {
      const existingBillIds = new Set(creditCard.billIds);

      // Determine date range (1 year if never synced, or from last update)
      const fromDate = creditCard.lastTransactionUpdate
        ? new Date(creditCard.lastTransactionUpdate)
        : subMonths(new Date(), 12);

      const toDate = new Date();

      const fromTransactionDate = format(fromDate, "yyyy-MM-dd");
      const toTransactionDate = format(toDate, "yyyy-MM-dd");

      let allTransactions: ApiCreditCardTransaction[] = [];
      let nextLink: string | undefined = undefined;
      let hasMore = true;

      // Paginate through all transactions
      while (hasMore) {
        const searchParams = !nextLink
          ? new URLSearchParams({
              fromTransactionDate,
              toTransactionDate,
            })
          : undefined;

        const response = await creditCardsApi.getAllTransactions(
          creditCard.consentId,
          creditCard.creditCardAccountId,
          searchParams,
          nextLink
        );

        allTransactions = allTransactions.concat(response.data);
        nextLink = response.links?.next;
        hasMore = !!nextLink;
      }

      const latestTransactionDateTimeMs = getLatestTransactionTimestampMs(
        allTransactions
      );

      const transactionIds = allTransactions.map(t => t.transactionId);
      let newTransactionsCount = 0;
      if (transactionIds.length > 0) {
        const existing = await prisma.creditCardTransaction.findMany({
          where: { transactionId: { in: transactionIds } },
          select: { transactionId: true },
        });
        const existingIds = new Set(existing.map(e => e.transactionId));
        newTransactionsCount = transactionIds.filter(
          id => !existingIds.has(id)
        ).length;
      }

      // Save transactions to database
      for (const apiTransaction of allTransactions) {
        try {
          const billExists =
            !!apiTransaction.billId &&
            existingBillIds.has(apiTransaction.billId);

          const data = {
            creditCardAccountId: creditCard.creditCardAccountId,
            identificationNumber: apiTransaction.identificationNumber,
            transactionName: apiTransaction.transactionName,
            billId: billExists ? apiTransaction.billId : null,
            billIdPlaceholder: apiTransaction.billId || null,
            creditDebitType:
              apiTransaction.creditDebitType as CreditCardTransactionCreditDebitType,
            transactionType:
              apiTransaction.transactionType as CreditCardTransactionTransactionType,
            transactionalAdditionalInfo:
              apiTransaction.transactionalAdditionalInfo || null,
            paymentType:
              apiTransaction.paymentType as CreditCardTransactionPaymentType,
            feeType: apiTransaction.feeType as CreditCardTransactionFeeType,
            feeTypeAdditionalInfo: apiTransaction.feeTypeAdditionalInfo || null,
            otherCreditsType:
              apiTransaction.otherCreditsType as CreditCardTransactionOtherCreditsType,
            otherCreditsAdditionalInfo:
              apiTransaction.otherCreditsAdditionalInfo || null,
            chargeIdentificator: apiTransaction.chargeIdentificator || null,
            chargeNumber: apiTransaction.chargeNumber,
            brazilianAmount: parseFloat(apiTransaction.brazilianAmount.amount),
            brazilianAmountCurrency: apiTransaction.brazilianAmount.currency,
            amount: parseFloat(apiTransaction.amount.amount),
            currency: apiTransaction.amount.currency,
            transactionDateTime: new Date(apiTransaction.transactionDateTime),
            billPostDate: apiTransaction.billPostDate
              ? new Date(`${apiTransaction.billPostDate}T00:00:00`)
              : null,
            payeeMCC: apiTransaction.payeeMCC || null,
            userId: creditCard.userId,
          };

          await prisma.creditCardTransaction.upsert({
            where: { transactionId: apiTransaction.transactionId },
            create: {
              transactionId: apiTransaction.transactionId,
              ...data,
            },
            update: data,
          });

          totalSynced++;
        } catch (error) {
          console.error(
            `  ❌ Error syncing transaction ${apiTransaction.transactionId}:`,
            error
          );
          totalFailed++;
        }
      }

      const shouldAdvanceLastTransactionUpdate = shouldAdvanceCursor(
        latestTransactionDateTimeMs,
        creditCard.lastTransactionUpdate
      );

      // Update last transaction sync time
      await prisma.creditCard.update({
        where: { creditCardAccountId: creditCard.creditCardAccountId },
        data: {
          lastTransactionSync: new Date(),
          ...(newTransactionsCount > 0 && shouldAdvanceLastTransactionUpdate
            ? { lastTransactionUpdate: new Date(latestTransactionDateTimeMs) }
            : {}),
        },
      });
    } catch (error) {
      console.error(
        `  ❌ Error syncing transactions for credit card ${creditCard.creditCardAccountId}:`,
        error
      );
      totalFailed++;
    }
  }

  console.log(`  ✅ ${totalSynced} transação(ões) de cartão sincronizada(s)`);
  if (totalFailed > 0) console.log(`  ⚠️  ${totalFailed} falhou(aram)`);

  return { synced: totalSynced, failed: totalFailed };
}

/**
 * Main sync function
 */
async function main() {
  const args = process.argv.slice(2);
  const userIdOrEmail = args[0];
  const skipUnified = args.includes("--skip-unified");
  const skipCategorize = args.includes("--skip-categorize");

  if (!userIdOrEmail) {
    console.error(
      "❌ Usage: npm run sync:user <user-id-or-email> [--skip-unified] [--skip-categorize]"
    );
    console.error("Example: npm run sync:user user@example.com --skip-unified");
    console.error("Example: npm run sync:user clxxx123 --skip-unified");
    process.exit(1);
  }

  console.log(
    "\n╔════════════════════════════════════════════════════════════════╗"
  );
  console.log(
    "║              USER DATA SYNCHRONIZATION SCRIPT                  ║"
  );
  console.log(
    "╚════════════════════════════════════════════════════════════════╝\n"
  );

  const stats: SyncStats = {
    consents: { synced: 0, failed: 0 },
    accounts: { synced: 0, failed: 0 },
    accountTransactions: { synced: 0, failed: 0 },
    creditCards: { synced: 0, failed: 0 },
    creditCardBills: { synced: 0, failed: 0 },
    creditCardTransactions: { synced: 0, failed: 0 },
    unifiedTransactions: { synced: 0, categorizing: 0 },
  };

  try {
    // Find user by ID or email
    console.log(`🔍 Buscando usuário: ${userIdOrEmail}`);

    // Try to find by ID first, then by email
    let user = await prisma.user.findUnique({
      where: { id: userIdOrEmail },
    });

    if (!user) {
      // Try finding by email
      user = await prisma.user.findUnique({
        where: { email: userIdOrEmail },
      });
    }

    if (!user) {
      console.error(`❌ Usuário não encontrado: ${userIdOrEmail}`);
      console.error(`   Tentou buscar por ID e email`);
      process.exit(1);
    }

    console.log(`✅ Encontrado: ${user.name} (${user.email})`);
    console.log(`   ID: ${user.id}`);

    // Get user CPF
    const cpf = user.cpf?.replace(/\D/g, "");
    if (!cpf) {
      console.log("⚠️  Usuário não possui CPF registrado");
      process.exit(0);
    }

    console.log(`   CPF: ${cpf}`);

    // 1. Sync consents
    stats.consents = await syncConsents(cpf, user.id);

    // Get synced consents
    let consents = await prisma.consent.findMany({
      where: { userId: user.id },
    });

    // 2. Sync accounts
    const accountsResult = await syncAccounts(consents, user.id);
    stats.accounts = {
      synced: accountsResult.synced,
      failed: accountsResult.failed,
    };

    consents = await prisma.consent.findMany({
      where: { userId: user.id },
    });

    // 3. Sync account transactions
    if (accountsResult.accounts.length > 0) {
      stats.accountTransactions = await syncAccountTransactions(
        accountsResult.accounts
      );
    } else {
      console.log(
        `\n💳 [3/6] Pulando transações de contas (nenhuma conta encontrada)`
      );
    }

    // 4. Sync credit cards
    const creditCardsResult = await syncCreditCards(consents, user.id);
    stats.creditCards = {
      synced: creditCardsResult.synced,
      failed: creditCardsResult.failed,
    };

    // 4.5. Sync credit card bills
    if (creditCardsResult.creditCards.length > 0) {
      stats.creditCardBills = await syncCreditCardBills(
        creditCardsResult.creditCards
      );
    } else {
      console.log(`\n📄 [4.5/6] Pulando faturas (nenhum cartão encontrado)`);
    }

    // 5. Sync credit card transactions
    if (creditCardsResult.creditCards.length > 0) {
      stats.creditCardTransactions = await syncCreditCardTransactions(
        creditCardsResult.creditCards
      );
    } else {
      console.log(
        `\n💳 [5/6] Pulando transações de cartão (nenhum cartão encontrado)`
      );
    }

    // 6. Sync unified transactions
    if (!skipUnified) {
      console.log(`\n🔄 [6/6] Sincronizando transações unificadas...`);
      try {
        const result = await syncNewUnifiedTransactionsWithoutCategories(
          user.id
        );
        stats.unifiedTransactions = {
          synced: result.totalProcessed,
          categorizing: result.needsCategorization
            ? result.uncategorizedCount
            : 0,
        };

        console.log(
          `  ✅ ${result.totalProcessed} transação(ões) unificada(s) processada(s)`
        );

        // Trigger categorization job if needed and not skipped
        if (result.needsCategorization && !skipCategorize) {
          console.log(
            `  🤖 Enfileirando job de categorização para ${result.uncategorizedCount} transação(ões)...`
          );
          await inngest.send({
            name: "transaction/categorize.requested",
            data: { userId: user.id },
          });
          console.log(`  📤 Job de categorização enfileirado com sucesso`);
        }
      } catch (error) {
        console.error(`  ❌ Erro ao sincronizar transações unificadas:`, error);
      }
    } else {
      console.log(
        `\n🔄 [6/6] Pulando sincronização de transações unificadas (--skip-unified)`
      );
    }

    // Print summary
    console.log(
      "\n╔════════════════════════════════════════════════════════════════╗"
    );
    console.log(
      "║                       SUMMARY REPORT                          ║"
    );
    console.log(
      "╚════════════════════════════════════════════════════════════════╝\n"
    );

    console.log(`👤 Usuário:                ${user.name}`);
    console.log(`📧 Email:                  ${user.email}`);
    console.log(`📱 CPF:                    ${cpf}\n`);

    console.log(
      `📱 Conexões:               ${stats.consents.synced} ✅  ${stats.consents.failed} ❌`
    );
    console.log(
      `🏦 Contas:                 ${stats.accounts.synced} ✅  ${stats.accounts.failed} ❌`
    );
    console.log(
      `💰 Transações (contas):    ${stats.accountTransactions.synced} ✅  ${stats.accountTransactions.failed} ❌`
    );
    console.log(
      `💳 Cartões:                ${stats.creditCards.synced} ✅  ${stats.creditCards.failed} ❌`
    );
    console.log(
      `📄 Faturas:                ${stats.creditCardBills.synced} ✅  ${stats.creditCardBills.failed} ❌`
    );
    console.log(
      `💳 Transações (cartões):   ${stats.creditCardTransactions.synced} ✅  ${stats.creditCardTransactions.failed} ❌`
    );

    if (!skipUnified) {
      console.log(
        `🔄 Transações unificadas:  ${stats.unifiedTransactions.synced} ✅`
      );
      if (stats.unifiedTransactions.categorizing > 0) {
        console.log(
          `🤖 Categorizando:          ${stats.unifiedTransactions.categorizing} transações`
        );
      }
    }

    console.log("\n✨ Sincronização completa!\n");
  } catch (error) {
    console.error("\n❌ Erro durante sincronização:");
    console.error(error instanceof Error ? error.message : String(error));
    if (error instanceof Error && error.stack) {
      console.error("\nStack trace:");
      console.error(error.stack);
    }
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
