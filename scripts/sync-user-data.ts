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
import { prisma } from "@/lib/prisma";
import { getConsentList, Consent, accountsApi, Account, creditCardsApi, CreditCard as CreditCardAccount, CreditCardBill as Bill } from "@/open-finance/api";
import { serializeConsent, serializeAccount, serializeTransaction, serializeCreditCard, serializeCreditCardTransaction, serializeCreditCardBill } from "@/lib/serializers";
import { isAfter, subMonths, format } from "date-fns";
import { logOpenFinanceError } from "@/open-finance/helper";
import { syncNewUnifiedTransactionsWithoutCategories } from "@/lib/sync-new-unified-transactions";
import { inngest } from "@/inngest/client";
import { ConsentStatus } from "@prisma/client";

// Validate required environment variables
function validateEnvironment() {
  const required = [
    'NEXT_PUBLIC_CELCOIN_API_URL',
    'NEXT_PUBLIC_CELCOIN_API_URL_CONSENT',
    'CELCOIN_RP_CLIENT_ID',
    'CELCOIN_RP_CLIENT_SECRET',
  ];

  const missing = required.filter(key => !process.env[key]);

  if (missing.length > 0) {
    console.error('❌ Erro: Variáveis de ambiente faltando:');
    missing.forEach(key => console.error(`   - ${key}`));
    console.error('\n💡 Verifique seu arquivo .env\n');
    process.exit(1);
  }
}

validateEnvironment();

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

  let apiConsents: Consent[] = [];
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
          const data = {
            status: apiConsent.status,
            statusUpdateDateTime: new Date(apiConsent.statusUpdateDateTime),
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

          const result = await prisma.consent.upsert({
            where: { consentId: apiConsent.id },
            create: {
              userId: userId,
              consentId: apiConsent.id,
              consentIdUrn: apiConsent.consentId,
              createdAt: new Date(apiConsent.creationDateTime),
              ...data,
            },
            update: data,
          });

          return serializeConsent(result);
        } catch (error) {
          console.error(`  ❌ Error processing consent ${apiConsent.id}:`, error);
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
  consents: any[]
): Promise<{ synced: number; failed: number; accounts: any[] }> {
  console.log(`\n🏦 [2/6] Sincronizando contas...`);

  const approvedConsents = consents.filter(c => c.status === ConsentStatus.AUTHORISED);

  if (approvedConsents.length === 0) {
    console.log(`  ⚠️  Nenhuma conexão autorizada encontrada`);
    return { synced: 0, failed: 0, accounts: [] };
  }

  let totalSynced = 0;
  let totalFailed = 0;
  const allAccounts: any[] = [];

  for (const consent of approvedConsents) {
    try {
      const apiAccounts = await accountsApi.getAllAccounts(consent.id);

      for (const apiAccount of apiAccounts) {
        try {
          const data = {
            compeCode: apiAccount.compeCode,
            branchCode: apiAccount.branchCode,
            number: apiAccount.number,
            checkDigit: apiAccount.checkDigit,
            type: apiAccount.type,
            subtype: apiAccount.subtype,
            currency: apiAccount.currency,
            balanceAmount: apiAccount.balances?.available?.amount,
            balanceCurrency: apiAccount.balances?.available?.currency,
            blockedBalanceAmount: apiAccount.balances?.blockedAmount?.amount,
            blockedBalanceCurrency: apiAccount.balances?.blockedAmount?.currency,
            automaticallyInvestedBalanceAmount: apiAccount.balances?.automaticallyInvestedAmount?.amount,
            automaticallyInvestedBalanceCurrency: apiAccount.balances?.automaticallyInvestedAmount?.currency,
          };

          const account = await prisma.account.upsert({
            where: { accountId: apiAccount.accountId },
            create: {
              accountId: apiAccount.accountId,
              consentId: consent.id,
              ...data,
            },
            update: {
              ...data,
              lastBalanceUpdate: new Date(),
            },
          });

          const serialized = serializeAccount(account);
          // Add consentId for API calls
          allAccounts.push({ ...serialized, _consentId: consent.id });
          totalSynced++;
        } catch (error) {
          console.error(`  ❌ Error syncing account ${apiAccount.accountId}:`, error);
          totalFailed++;
        }
      }
    } catch (error) {
      console.error(`  ❌ Error fetching accounts for consent ${consent.id}:`, error);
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
  accounts: any[]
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

      let allTransactions: any[] = [];
      let nextLink: string | undefined = undefined;
      let hasMore = true;

      // Paginate through all transactions
      while (hasMore) {
        const searchParams = !nextLink ? new URLSearchParams({
          fromBookingDate,
          toBookingDate,
        }) : undefined;

        const response = await accountsApi.getTransactions(
          account._consentId,
          account.accountId,
          searchParams,
          nextLink
        );

        allTransactions = allTransactions.concat(response.data);
        nextLink = response.links?.next;
        hasMore = !!nextLink;
      }

      // Save transactions to database
      for (const apiTransaction of allTransactions) {
        try {
          const data = {
            accountId: account.id,
            type: apiTransaction.type,
            status: apiTransaction.status,
            transactionName: apiTransaction.transactionName,
            creditDebitType: apiTransaction.creditDebitType,
            amount: apiTransaction.amount,
            transactionCurrency: apiTransaction.transactionCurrency,
            transactionDate: new Date(apiTransaction.transactionDate),
            partieCnpjCpf: apiTransaction.partieCnpjCpf,
            partiePersonType: apiTransaction.partiePersonType,
            partieCompeCode: apiTransaction.partieCompeCode,
            partieBranchCode: apiTransaction.partieBranchCode,
            partieNumber: apiTransaction.partieNumber,
            partieCheckDigit: apiTransaction.partieCheckDigit,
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
          console.error(`  ❌ Error syncing transaction ${apiTransaction.transactionId}:`, error);
          totalFailed++;
        }
      }

      // Update last transaction sync time
      await prisma.account.update({
        where: { id: account.id },
        data: { lastTransactionUpdate: new Date() },
      });

    } catch (error) {
      console.error(`  ❌ Error syncing transactions for account ${account.accountId}:`, error);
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
  consents: any[]
): Promise<{ synced: number; failed: number; creditCards: any[] }> {
  console.log(`\n💳 [4/6] Sincronizando cartões de crédito...`);

  const approvedConsents = consents.filter(c => c.status === ConsentStatus.AUTHORISED);

  if (approvedConsents.length === 0) {
    console.log(`  ⚠️  Nenhuma conexão autorizada encontrada`);
    return { synced: 0, failed: 0, creditCards: [] };
  }

  let totalSynced = 0;
  let totalFailed = 0;
  const allCreditCards: any[] = [];

  for (const consent of approvedConsents) {
    try {
      const apiCreditCards = await creditCardsApi.getAllCreditCards(consent.id);

      for (const apiCreditCard of apiCreditCards) {
        try {
          const data = {
            name: apiCreditCard.name,
            productType: apiCreditCard.productType,
            productAdditionalInfo: apiCreditCard.productAdditionalInfo,
            creditCardNetwork: apiCreditCard.creditCardNetwork,
            networkAdditionalInfo: apiCreditCard.networkAdditionalInfo,
            paymentMethodCode: apiCreditCard.paymentMethod?.code,
            paymentMethodAdditionalInfo: apiCreditCard.paymentMethod?.additionalInfo,
          };

          const creditCard = await prisma.creditCard.upsert({
            where: { creditCardAccountId: apiCreditCard.creditCardAccountId },
            create: {
              creditCardAccountId: apiCreditCard.creditCardAccountId,
              consentId: consent.id,
              ...data,
            },
            update: data,
          });

          const serialized = serializeCreditCard(creditCard);
          // Add consentId for API calls
          allCreditCards.push({ ...serialized, _consentId: consent.id });
          totalSynced++;
        } catch (error) {
          console.error(`  ❌ Error syncing credit card ${apiCreditCard.creditCardAccountId}:`, error);
          totalFailed++;
        }
      }
    } catch (error) {
      console.error(`  ❌ Error fetching credit cards for consent ${consent.id}:`, error);
      totalFailed++;
    }
  }

  console.log(`  ✅ ${totalSynced} cartão(ões) sincronizado(s)`);
  if (totalFailed > 0) console.log(`  ⚠️  ${totalFailed} falhou(aram)`);

  return { synced: totalSynced, failed: totalFailed, creditCards: allCreditCards };
}

/**
 * Sync credit card bills
 */
async function syncCreditCardBills(
  creditCards: any[]
): Promise<{ synced: number; failed: number }> {
  console.log(`\n📄 [4.5/6] Sincronizando faturas de cartão...`);

  let totalSynced = 0;
  let totalFailed = 0;

  for (const creditCard of creditCards) {
    try {
      const apiBills = await creditCardsApi.getBills(creditCard._consentId, creditCard.creditCardAccountId);

      for (const apiBill of apiBills) {
        try {
          const data = {
            year: apiBill.year,
            month: apiBill.month,
            dueDate: apiBill.dueDate ? new Date(apiBill.dueDate) : null,
            billTotalAmount: apiBill.billTotalAmount,
            billTotalAmountCurrency: apiBill.billTotalAmountCurrency,
            billMinimumAmount: apiBill.billMinimumAmount,
            billMinimumAmountCurrency: apiBill.billMinimumAmountCurrency,
            isInstalment: apiBill.isInstalment,
          };

          await prisma.creditCardBill.upsert({
            where: {
              creditCardId_year_month: {
                creditCardId: creditCard.id,
                year: apiBill.year,
                month: apiBill.month,
              },
            },
            create: {
              creditCardId: creditCard.id,
              ...data,
            },
            update: data,
          });

          totalSynced++;
        } catch (error) {
          console.error(`  ❌ Error syncing bill for ${creditCard.name}:`, error);
          totalFailed++;
        }
      }
    } catch (error) {
      console.error(`  ❌ Error fetching bills for credit card ${creditCard.creditCardAccountId}:`, error);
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
  creditCards: any[]
): Promise<{ synced: number; failed: number }> {
  console.log(`\n💳 [5/6] Sincronizando transações de cartão...`);

  let totalSynced = 0;
  let totalFailed = 0;

  for (const creditCard of creditCards) {
    try {
      // Determine date range (1 year if never synced, or from last update)
      const fromDate = creditCard.lastTransactionUpdate
        ? new Date(creditCard.lastTransactionUpdate)
        : subMonths(new Date(), 12);

      const toDate = new Date();

      const fromTransactionDate = format(fromDate, "yyyy-MM-dd");
      const toTransactionDate = format(toDate, "yyyy-MM-dd");

      let allTransactions: any[] = [];
      let nextLink: string | undefined = undefined;
      let hasMore = true;

      // Paginate through all transactions
      while (hasMore) {
        const searchParams = !nextLink ? new URLSearchParams({
          fromTransactionDate,
          toTransactionDate,
        }) : undefined;

        const response = await creditCardsApi.getAllTransactions(
          creditCard._consentId,
          creditCard.creditCardAccountId,
          searchParams,
          nextLink
        );

        allTransactions = allTransactions.concat(response.data);
        nextLink = response.links?.next;
        hasMore = !!nextLink;
      }

      // Save transactions to database
      for (const apiTransaction of allTransactions) {
        try {
          const data = {
            creditCardId: creditCard.id,
            identificationNumber: apiTransaction.identificationNumber,
            lineName: apiTransaction.lineName,
            transactionName: apiTransaction.transactionName,
            billId: apiTransaction.billId,
            creditDebitType: apiTransaction.creditDebitType,
            transactionType: apiTransaction.transactionType,
            transactionalAdditionalInfo: apiTransaction.transactionalAdditionalInfo,
            paymentType: apiTransaction.paymentType,
            feeType: apiTransaction.feeType,
            feeTypeAdditionalInfo: apiTransaction.feeTypeAdditionalInfo,
            otherCreditsType: apiTransaction.otherCreditsType,
            otherCreditsAdditionalInfo: apiTransaction.otherCreditsAdditionalInfo,
            chargeIdentificator: apiTransaction.chargeIdentificator,
            chargeNumber: apiTransaction.chargeNumber,
            brazilianAmount: apiTransaction.brazilianAmount,
            amount: apiTransaction.amount,
            currency: apiTransaction.currency,
            transactionDate: new Date(apiTransaction.transactionDate),
            billPostDate: apiTransaction.billPostDate ? new Date(apiTransaction.billPostDate) : null,
            payeeMCC: apiTransaction.payeeMCC,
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
          console.error(`  ❌ Error syncing transaction ${apiTransaction.transactionId}:`, error);
          totalFailed++;
        }
      }

      // Update last transaction sync time
      await prisma.creditCard.update({
        where: { id: creditCard.id },
        data: { lastTransactionUpdate: new Date() },
      });

    } catch (error) {
      console.error(`  ❌ Error syncing transactions for credit card ${creditCard.creditCardAccountId}:`, error);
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
    console.error("❌ Usage: npm run sync:user <user-id-or-email> [--skip-unified] [--skip-categorize]");
    console.error("Example: npm run sync:user user@example.com --skip-unified");
    console.error("Example: npm run sync:user clxxx123 --skip-unified");
    process.exit(1);
  }

  console.log("\n╔════════════════════════════════════════════════════════════════╗");
  console.log("║              USER DATA SYNCHRONIZATION SCRIPT                  ║");
  console.log("╚════════════════════════════════════════════════════════════════╝\n");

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
    const consents = await prisma.consent.findMany({
      where: { userId: user.id },
    });

    const serializedConsents = consents.map(serializeConsent);

    // 2. Sync accounts
    const accountsResult = await syncAccounts(serializedConsents);
    stats.accounts = { synced: accountsResult.synced, failed: accountsResult.failed };

    // 3. Sync account transactions
    if (accountsResult.accounts.length > 0) {
      stats.accountTransactions = await syncAccountTransactions(accountsResult.accounts);
    } else {
      console.log(`\n💳 [3/6] Pulando transações de contas (nenhuma conta encontrada)`);
    }

    // 4. Sync credit cards
    const creditCardsResult = await syncCreditCards(serializedConsents);
    stats.creditCards = { synced: creditCardsResult.synced, failed: creditCardsResult.failed };

    // 4.5. Sync credit card bills
    if (creditCardsResult.creditCards.length > 0) {
      stats.creditCardBills = await syncCreditCardBills(creditCardsResult.creditCards);
    } else {
      console.log(`\n📄 [4.5/6] Pulando faturas (nenhum cartão encontrado)`);
    }

    // 5. Sync credit card transactions
    if (creditCardsResult.creditCards.length > 0) {
      stats.creditCardTransactions = await syncCreditCardTransactions(creditCardsResult.creditCards);
    } else {
      console.log(`\n💳 [5/6] Pulando transações de cartão (nenhum cartão encontrado)`);
    }

    // 6. Sync unified transactions
    if (!skipUnified) {
      console.log(`\n🔄 [6/6] Sincronizando transações unificadas...`);
      try {
        const result = await syncNewUnifiedTransactionsWithoutCategories(user.id);
        stats.unifiedTransactions = {
          synced: result.totalProcessed,
          categorizing: result.needsCategorization ? result.uncategorizedCount : 0,
        };

        console.log(`  ✅ ${result.totalProcessed} transação(ões) unificada(s) processada(s)`);

        // Trigger categorization job if needed and not skipped
        if (result.needsCategorization && !skipCategorize) {
          console.log(`  🤖 Enfileirando job de categorização para ${result.uncategorizedCount} transação(ões)...`);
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
      console.log(`\n🔄 [6/6] Pulando sincronização de transações unificadas (--skip-unified)`);
    }

    // Print summary
    console.log("\n╔════════════════════════════════════════════════════════════════╗");
    console.log("║                       SUMMARY REPORT                          ║");
    console.log("╚════════════════════════════════════════════════════════════════╝\n");

    console.log(`👤 Usuário:                ${user.name}`);
    console.log(`📧 Email:                  ${user.email}`);
    console.log(`📱 CPF:                    ${cpf}\n`);

    console.log(`📱 Conexões:               ${stats.consents.synced} ✅  ${stats.consents.failed} ❌`);
    console.log(`🏦 Contas:                 ${stats.accounts.synced} ✅  ${stats.accounts.failed} ❌`);
    console.log(`💰 Transações (contas):    ${stats.accountTransactions.synced} ✅  ${stats.accountTransactions.failed} ❌`);
    console.log(`💳 Cartões:                ${stats.creditCards.synced} ✅  ${stats.creditCards.failed} ❌`);
    console.log(`📄 Faturas:                ${stats.creditCardBills.synced} ✅  ${stats.creditCardBills.failed} ❌`);
    console.log(`💳 Transações (cartões):   ${stats.creditCardTransactions.synced} ✅  ${stats.creditCardTransactions.failed} ❌`);

    if (!skipUnified) {
      console.log(`🔄 Transações unificadas:  ${stats.unifiedTransactions.synced} ✅`);
      if (stats.unifiedTransactions.categorizing > 0) {
        console.log(`🤖 Categorizando:          ${stats.unifiedTransactions.categorizing} transações`);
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
