import { prisma } from "./prisma";
import {
  accountsApi,
  creditCardsApi,
  type CreditCardTransaction,
} from "@/open-finance/api";
import {
  ConsentStatus,
  CreditCardTransactionCreditDebitType,
  CreditCardTransactionFeeType,
  CreditCardTransactionOtherCreditsType,
  CreditCardTransactionPaymentType,
  CreditCardTransactionTransactionType,
} from "@prisma/client";
import { AxiosError } from "axios";
import { isAfter, subDays } from "date-fns";
import { openFinanceTokenManager } from "@/open-finance/openFinanceTokenManager";
import { syncNewUnifiedTransactionsWithoutCategories } from "./sync-new-unified-transactions";
import { inngest } from "@/inngest/client";
import * as Sentry from "@sentry/nextjs";
import {
  getLatestTransactionTimestampMs,
  shouldAdvanceCursor,
} from "@/lib/sync-cursor";

export interface SyncResult {
  userId: string;
  userName: string | null;
  accountId?: string;
  creditCardId?: string;
  success: boolean;
  transactionCount?: number;
  error?: string;
}

export interface SyncSummary {
  status: "completed" | "error";
  duration: string;
  accounts: {
    total: number;
    successful: number;
    failed: number;
  };
  creditCards: {
    total: number;
    successful: number;
    failed: number;
  };
  transactions: {
    total: number;
    creditCardsTransactions: number;
    accountsTransactions: number;
  };
  results: SyncResult[];
  message?: string;
  usersWithNewTransactions: string[];
}

export interface UnifiedTransactionsSyncSummary {
  usersProcessed: number;
  totalTransactions: number;
  categorizationQueued: number;
  usersFailed: number;
  errors: Array<{ userId: string; error: string }>;
  newTransactionsInserted: number; // Número de transações novas inseridas
  categorizedCount: number; // Número de transações que foram categorizadas (não são null)
}

export async function performDailyTransactionSync(): Promise<SyncSummary> {
  console.log("🔄 Starting daily transaction sync job...");
  const startTime = Date.now();
  const syncResults: SyncResult[] = [];

  try {
    // 1. Find all users with authorized consents
    const usersWithActiveConsents = await prisma.user.findMany({
      where: {
        consents: {
          some: {
            status: ConsentStatus.AUTHORISED,
          },
        },
      },
      include: {
        consents: {
          where: {
            status: ConsentStatus.AUTHORISED,
          },
          include: {
            accounts: true,
            creditCards: {
              include: {
                bills: {
                  where: {
                    dueDate: {
                      gte: subDays(new Date(), 60), // past 60 days
                    },
                  },
                  select: {
                    billId: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    console.log(
      `📊 Found ${usersWithActiveConsents.length} users with active consents`
    );

    // 2. Collect all accounts that need syncing
    const accountsToSync: Array<{
      accountId: string;
      userId: string;
      userName: string | null;
      consentId: string;
      userClerkId?: string; // For better logging
      lastTransactionUpdate: Date | null;
      lastTransactionSync: Date | null;
    }> = [];

    const creditCardsToSync: Array<{
      creditCardAccountId: string;
      userId: string;
      userName: string | null;
      consentId: string;
      userClerkId?: string; // For better logging
      lastTransactionUpdate: Date | null;
      lastTransactionSync: Date | null;
      billIds: string[];
    }> = [];

    usersWithActiveConsents.forEach(user => {
      user.consents.forEach(consent => {
        consent.accounts.forEach(account => {
          accountsToSync.push({
            accountId: account.accountId,
            userId: user.id,
            userName: user.name,
            consentId: consent.consentId,
            userClerkId: user.clerkId,
            lastTransactionUpdate: account.lastTransactionUpdate,
            lastTransactionSync: account.lastTransactionSync,
          });
        });
        consent.creditCards.forEach(creditCard => {
          creditCardsToSync.push({
            creditCardAccountId: creditCard.creditCardAccountId,
            userId: user.id,
            userName: user.name,
            consentId: consent.consentId,
            userClerkId: user.clerkId,
            lastTransactionUpdate: creditCard.lastTransactionUpdate,
            lastTransactionSync: creditCard.lastTransactionSync,
            billIds: creditCard.bills.flatMap(bill => bill.billId),
          });
        });
      });
    });

    console.log(
      `🏦 Found ${accountsToSync.length} accounts to sync + ${creditCardsToSync.length} credit cards to sync`
    );

    // 3. Sync transactions for each account
    const accountResults = await Promise.all(
      accountsToSync.map(async account => {
        try {
          const transactionsData = await accountsApi.getTransactionsCurrent(
            account.consentId,
            account.accountId
          );

          // Get transactions after the last transaction update
          const transactionsAfterLastUpdate = transactionsData.data.filter(
            t => {
              if (!account.lastTransactionUpdate) return true;
              return isAfter(
                new Date(t.transactionDateTime),
                account.lastTransactionUpdate
              );
            }
          );

          const latestTransactionDateTimeMs = getLatestTransactionTimestampMs(
            transactionsData.data
          );

          const openFinanceTransactions = transactionsAfterLastUpdate.map(
            t => ({
              transactionId: t.transactionId,
              transactionName: t.transactionName,
              amount: parseFloat(t.transactionAmount.amount),
              currency: t.transactionAmount.currency,
              transactionDateTime: t.transactionDateTime,
              creditDebitType: t.creditDebitType,
              completedAuthorisedPaymentType: t.completedAuthorisedPaymentType,
              type: t.type,
              partieCnpjCpf: t.partieCnpjCpf,
              partiePersonType: t.partiePersonType,
              partieCompeCode: t.partieCompeCode,
              partieBranchCode: t.partieBranchCode,
              partieNumber: t.partieNumber,
              partieCheckDigit: t.partieCheckDigit,
              accountId: account.accountId,
              userId: account.userId,
            })
          );

          let insertedTransactions = 0;

          if (openFinanceTransactions.length > 0) {
            const insertResult = await prisma.transaction.createMany({
              data: openFinanceTransactions,
              skipDuplicates: true,
            });
            insertedTransactions = insertResult.count;
          }

          if (insertedTransactions > 0) {
            console.log(
              `✅ Successfully synced ${insertedTransactions} transactions for account ${account.accountId} (${account.userName})`
            );
          } else if (openFinanceTransactions.length > 0) {
            console.log(
              `⚠️ ${openFinanceTransactions.length} transactions already synced for account ${account.accountId} (${account.userName})`
            );
          } else {
            console.log(
              `📭 No new transactions for account ${account.accountId} (${account.userName})`
            );
          }

          const now = new Date();
          const shouldAdvanceLastTransactionUpdate = shouldAdvanceCursor(
            latestTransactionDateTimeMs,
            account.lastTransactionUpdate
          );

          await prisma.account.update({
            where: { accountId: account.accountId },
            data: {
              lastTransactionSync: now,
              ...(shouldAdvanceLastTransactionUpdate
                ? {
                    lastTransactionUpdate: new Date(
                      latestTransactionDateTimeMs
                    ),
                  }
                : {}),
            },
          });

          return {
            userId: account.userId,
            userName: account.userName,
            accountId: account.accountId,
            success: true,
            transactionCount: insertedTransactions,
          };
        } catch (error) {
          const axiosError = error as AxiosError;
          console.error(
            `❌ Error syncing account ${account.accountId} (${account.userName}): HTTP ${axiosError?.status}`,
            axiosError.message
          );

          return {
            userId: account.userId,
            userName: account.userName,
            accountId: account.accountId,
            success: false,
            error: axiosError?.message || "Unknown error",
          };
        }
      })
    );

    // 4. Sync transactions for each credit card
    const creditCardResults = await Promise.all(
      creditCardsToSync.map(async creditCard => {
        try {
          // Sync bills
          const creditCardBillsData = await creditCardsApi.getBills(
            creditCard.consentId,
            creditCard.creditCardAccountId
          );

          // Create bills in the database
          await prisma.creditCardBill.createMany({
            data: creditCardBillsData.map(bill => ({
              billId: bill.billId,
              dueDate: new Date(`${bill.dueDate}T00:00:00`),
              billTotalAmount: parseFloat(bill.billTotalAmount.amount),
              billTotalAmountCurrency: bill.billTotalAmount.currency,
              billMinimumAmount: parseFloat(bill.billMinimumAmount.amount),
              billMinimumAmountCurrency: bill.billMinimumAmount.currency,
              isInstalment: bill.isInstalment,
              creditCardAccountId: creditCard.creditCardAccountId,
            })),
            skipDuplicates: true,
          });
          console.log(
            `✅ Successfully synced ${creditCardBillsData.length} bills for credit card ${creditCard.creditCardAccountId} (${creditCard.userName})`
          );

          const mapToDbTransaction = (t: CreditCardTransaction) => ({
            transactionId: t.transactionId,
            identificationNumber: t.identificationNumber,
            transactionName: t.transactionName,
            // Only add billId if it exists in the database
            billId:
              creditCardBillsData.find(bill => bill.billId === t.billId) ||
              creditCard.billIds.includes(t.billId)
                ? t.billId
                : null,
            // Always add billIdPlaceholder (even if not in database yet, so we can save transaction)
            billIdPlaceholder: t.billId || null,
            creditDebitType:
              t.creditDebitType as CreditCardTransactionCreditDebitType,
            transactionType:
              t.transactionType as CreditCardTransactionTransactionType,
            transactionalAdditionalInfo: t.transactionalAdditionalInfo || null,
            paymentType: t.paymentType as CreditCardTransactionPaymentType,
            feeType: t.feeType as CreditCardTransactionFeeType,
            feeTypeAdditionalInfo: t.feeTypeAdditionalInfo || null,
            otherCreditsType:
              t.otherCreditsType as CreditCardTransactionOtherCreditsType,
            otherCreditsAdditionalInfo: t.otherCreditsAdditionalInfo || null,
            chargeIdentificator: t.chargeIdentificator || null,
            chargeNumber: t.chargeNumber,
            brazilianAmount: parseFloat(t.brazilianAmount.amount),
            brazilianAmountCurrency: t.brazilianAmount.currency,
            amount: parseFloat(t.amount.amount),
            currency: t.amount.currency,
            transactionDateTime: t.transactionDateTime,
            // NOTE: The billPostDate is a date without time, so we need to set it to 00:00:00
            billPostDate: t.billPostDate
              ? new Date(`${t.billPostDate}T00:00:00`)
              : null,
            payeeMCC: t.payeeMCC || null,
            creditCardAccountId: creditCard.creditCardAccountId,
            userId: creditCard.userId,
          });

          // Sync transactions
          const creditCardTransactionsData =
            await creditCardsApi.getCurrentTransactions(
              creditCard.consentId,
              creditCard.creditCardAccountId
            );

          // Get transactions after the last transaction update
          const creditCardTransactionsAfterLastUpdate =
            creditCardTransactionsData.data.filter(t => {
              if (!creditCard.lastTransactionUpdate) return true;
              return isAfter(
                new Date(t.transactionDateTime),
                creditCard.lastTransactionUpdate
              );
            });

          let openFinanceCreditCardTransactions =
            creditCardTransactionsAfterLastUpdate.map(mapToDbTransaction);

          const currentTransactionsMaxMs = getLatestTransactionTimestampMs(
            creditCardTransactionsData.data
          );

          let billTransactionsForCursor: CreditCardTransaction[] = [];

          // Fallback: some issuers don't populate transactions-current. If none found, fetch by bill
          if (openFinanceCreditCardTransactions.length === 0) {
            const billIdsFromApi = creditCardBillsData.map(bill => bill.billId);
            const billIdsToFetch =
              billIdsFromApi.length > 0 ? billIdsFromApi : creditCard.billIds;

            if (billIdsToFetch.length > 0) {
              console.log(
                `ℹ️ No transactions in transactions-current for credit card ${creditCard.creditCardAccountId}. ` +
                  `Falling back to ${billIdsToFetch.length} bill(s).`
              );

              const billTransactions = (
                await Promise.all(
                  billIdsToFetch.map(async billId => {
                    const transactions =
                      await creditCardsApi.getBillTransactions(
                        creditCard.consentId,
                        creditCard.creditCardAccountId,
                        billId
                      );
                    return transactions;
                  })
                )
              ).flat();

              const billTransactionsAfterLastUpdate = billTransactions.filter(
                t => {
                  if (!creditCard.lastTransactionUpdate) return true;
                  return isAfter(
                    new Date(t.transactionDateTime),
                    creditCard.lastTransactionUpdate
                  );
                }
              );

              const uniqueTransactionsMap = new Map<
                string,
                CreditCardTransaction
              >();
              billTransactionsAfterLastUpdate.forEach(t => {
                if (!uniqueTransactionsMap.has(t.transactionId)) {
                  uniqueTransactionsMap.set(t.transactionId, t);
                }
              });

              openFinanceCreditCardTransactions = Array.from(
                uniqueTransactionsMap.values()
              ).map(mapToDbTransaction);

              billTransactionsForCursor = billTransactions;
            }
          }

          const billTransactionsMaxMs = getLatestTransactionTimestampMs(
            billTransactionsForCursor
          );

          const latestTransactionDateTimeMs = Math.max(
            currentTransactionsMaxMs,
            billTransactionsMaxMs
          );

          let insertedTransactions = 0;

          if (openFinanceCreditCardTransactions.length > 0) {
            // Use Prisma's createMany to insert new transactions in bulk, skipping duplicates by transactionId
            const insertResult = await prisma.creditCardTransaction.createMany({
              data: openFinanceCreditCardTransactions,
              skipDuplicates: true,
            });
            insertedTransactions = insertResult.count;
          }

          if (insertedTransactions > 0) {
            console.log(
              `✅ Successfully synced ${insertedTransactions} transactions for credit card ${creditCard.creditCardAccountId} (${creditCard.userName})`
            );
          } else if (openFinanceCreditCardTransactions.length > 0) {
            console.log(
              `⚠️ ${openFinanceCreditCardTransactions.length} transactions already synced for credit card ${creditCard.creditCardAccountId} (${creditCard.userName})`
            );
          } else {
            console.log(
              `📭 No new transactions for credit card ${creditCard.creditCardAccountId} (${creditCard.userName})`
            );
          }

          const now = new Date();
          const shouldAdvanceLastTransactionUpdate = shouldAdvanceCursor(
            latestTransactionDateTimeMs,
            creditCard.lastTransactionUpdate
          );

          await prisma.creditCard.update({
            where: { creditCardAccountId: creditCard.creditCardAccountId },
            data: {
              lastTransactionSync: now,
              ...(shouldAdvanceLastTransactionUpdate
                ? {
                    lastTransactionUpdate: new Date(
                      latestTransactionDateTimeMs
                    ),
                  }
                : {}),
            },
          });

          return {
            userId: creditCard.userId,
            userName: creditCard.userName,
            creditCardId: creditCard.creditCardAccountId,
            success: true,
            transactionCount: insertedTransactions,
          };
        } catch (error) {
          const axiosError = error as AxiosError;
          console.error(
            `❌ Error syncing credit card ${creditCard.creditCardAccountId}: HTTP ${axiosError?.status}`,
            axiosError.message
          );

          return {
            userId: creditCard.userId,
            userName: creditCard.userName,
            creditCardId: creditCard.creditCardAccountId,
            success: false,
            error: axiosError?.message || "Unknown error",
          };
        }
      })
    );

    // 5. Combine results
    syncResults.push(...accountResults, ...creditCardResults);

    // 4. Generate summary
    const successCount = accountResults.filter(r => r.success).length;
    const errorCount = accountResults.filter(r => !r.success).length;
    const creditCardsSuccessCount = creditCardResults.filter(
      r => r.success
    ).length;
    const creditCardsErrorCount = creditCardResults.filter(
      r => !r.success
    ).length;

    const totalTransactions = {
      creditCardsTransactions: creditCardResults.reduce(
        (acc, curr) => acc + (curr.transactionCount || 0),
        0
      ),
      accountsTransactions: accountResults.reduce(
        (acc, curr) => acc + (curr.transactionCount || 0),
        0
      ),
    };

    const duration = Date.now() - startTime;

    const message = `🎉 Sync completed in ${duration}ms.
      ${successCount}/${accountsToSync.length} accounts synced successfully (${errorCount} failed).
      ${creditCardsSuccessCount}/${creditCardsToSync.length} credit cards synced successfully (${creditCardsErrorCount} failed).`;

    const usersWithNewTransactions = Array.from(
      new Set(
        syncResults
          .filter(result => (result.transactionCount ?? 0) > 0)
          .map(result => result.userId)
      )
    );

    const summary: SyncSummary = {
      status: "completed",
      duration: `${duration}ms`,
      accounts: {
        total: accountsToSync.length,
        successful: successCount,
        failed: errorCount,
      },
      creditCards: {
        total: creditCardsToSync.length,
        successful: creditCardsSuccessCount,
        failed: creditCardsErrorCount,
      },
      transactions: {
        total:
          totalTransactions.creditCardsTransactions +
          totalTransactions.accountsTransactions,
        creditCardsTransactions: totalTransactions.creditCardsTransactions,
        accountsTransactions: totalTransactions.accountsTransactions,
      },
      results: syncResults,
      message,
      usersWithNewTransactions,
    };

    const summaryLines = message
      .split("\n")
      .map(line => line.trim())
      .filter(line => line.length > 0);
    const totalsLabel = `📊 Novas transações sincronizadas: contas=${totalTransactions.accountsTransactions}, cartões=${totalTransactions.creditCardsTransactions}`;
    const contentLines = [...summaryLines, totalsLabel];
    const contentWidth = Math.max(60, ...contentLines.map(line => line.length));
    const horizontalBorder = "─".repeat(contentWidth + 2);
    console.log(`┌${horizontalBorder}┐`);
    contentLines.forEach(line => {
      console.log(`│ ${line.padEnd(contentWidth)} │`);
    });
    console.log(`└${horizontalBorder}┘`);

    return summary;
  } catch (error) {
    console.error("❌ Fatal error in daily sync job:", error);

    const duration = Date.now() - startTime;
    return {
      status: "error",
      message: error instanceof Error ? error.message : "Unknown error",
      duration: `${duration}ms`,
      accounts: { total: 0, successful: 0, failed: 0 },
      creditCards: { total: 0, successful: 0, failed: 0 },
      transactions: {
        total: 0,
        creditCardsTransactions: 0,
        accountsTransactions: 0,
      },
      results: syncResults,
      usersWithNewTransactions: [],
    };
  } finally {
    openFinanceTokenManager.cleanupAll();
    console.log("🔄 Open Finance token manager cleaned up");
  }
}

/**
 * Synchronizes unified transactions for multiple users using parallel batch processing.
 *
 * Performance: Processes users in batches to balance speed and database load.
 * - BATCH_SIZE: 3 users processed simultaneously
 * - Each user uses ~4 database connections
 * - Total: 3 × 4 = 12 connections (pool size: 20, margin: 8)
 *
 * Error Handling: Uses Promise.allSettled to ensure one user's failure
 * doesn't block others. Failed syncs are logged but don't throw.
 *
 * Categorization: Always checks for uncategorized transactions (both new and existing)
 * and enqueues categorization jobs. This ensures that old uncategorized transactions
 * are also processed when sync-all is triggered.
 *
 * @param userIds - Array of user IDs to sync transactions for
 * @returns Summary with counts of processed users, transactions, and queued categorizations
 */
export async function syncUnifiedTransactionsForUsers(
  userIds: string[]
): Promise<UnifiedTransactionsSyncSummary> {
  const startTime = Date.now();
  const uniqueUserIds = Array.from(new Set(userIds));

  const summary: UnifiedTransactionsSyncSummary = {
    usersProcessed: 0,
    totalTransactions: 0,
    categorizationQueued: 0,
    usersFailed: 0,
    errors: [],
    newTransactionsInserted: 0,
    categorizedCount: 0,
  };

  if (uniqueUserIds.length === 0) {
    return summary;
  }

  console.log(
    `🔄 Starting unified transactions sync for ${uniqueUserIds.length} users`
  );

  // BATCH_SIZE: Configured for connection_limit=20
  // Calculation: 3 users × 4 connections/user = 12 connections used
  // Leaves 8 connections for other operations (queries, categorization jobs, etc.)
  const BATCH_SIZE = 3;
  const totalBatches = Math.ceil(uniqueUserIds.length / BATCH_SIZE);

  for (let i = 0; i < uniqueUserIds.length; i += BATCH_SIZE) {
    const batch = uniqueUserIds.slice(i, i + BATCH_SIZE);
    const batchNumber = Math.floor(i / BATCH_SIZE) + 1;

    console.log(
      `📦 Processing batch ${batchNumber}/${totalBatches} (${batch.length} users: ${batch.join(", ")})`
    );

    const batchResults = await Promise.allSettled(
      batch.map(async userId => {
        const result =
          await syncNewUnifiedTransactionsWithoutCategories(userId);
        const transactionsCount = result.totalProcessed ?? 0;

        return { userId, success: true, transactionsCount };
      })
    );

    // Process batch results and update summary
    batchResults.forEach((result, index) => {
      const userId = batch[index];
      if (result.status === "fulfilled") {
        const { transactionsCount } = result.value;
        summary.usersProcessed += 1;
        // newTransactionsInserted: apenas transações novas inseridas nesta fase
        summary.newTransactionsInserted += transactionsCount;
      } else {
        const message =
          result.reason instanceof Error
            ? result.reason.message
            : "Unknown error during unified sync";

        summary.usersFailed += 1;
        summary.errors.push({ userId, error: message });

        console.error(
          `❌ Failed to sync unified transactions for user ${userId}:`,
          message
        );
      }
    });

    // Log batch completion summary
    const succeeded = batchResults.filter(
      result => result.status === "fulfilled"
    ).length;
    const failed = batchResults.filter(
      result => result.status === "rejected"
    ).length;

    console.log(
      `✅ Batch ${batchNumber}/${totalBatches} completed: ${succeeded} succeeded, ${failed} failed`
    );

    // Log errors for failed promises
    batchResults.forEach((result, index) => {
      if (result.status === "rejected") {
        const userId = batch[index];
        console.error(
          `❌ Batch ${batchNumber} - User ${userId} failed:`,
          result.reason
        );
      }
    });
  }

  // PHASE 2: Check for uncategorized transactions (old and new) and enqueue categorization jobs

  // Otimização: usar groupBy para evitar N+1 queries
  // Buscar contagem de transações não categorizadas para todos os usuários de uma vez
  const uncategorizedCounts = await prisma.unifiedTransactions.groupBy({
    by: ["userId"],
    where: {
      userId: { in: uniqueUserIds },
      category: null,
      isInvestment: false,
      sameHolder: false,
      isBillPayment: false,
    },
    _count: {
      _all: true,
    },
  });

  // Buscar contagem de transações categorizadas para todos os usuários de uma vez
  const categorizedCounts = await prisma.unifiedTransactions.groupBy({
    by: ["userId"],
    where: {
      userId: { in: uniqueUserIds },
      category: { not: null },
      isInvestment: false,
      sameHolder: false,
      isBillPayment: false,
    },
    _count: {
      _all: true,
    },
  });

  // Criar mapas para acesso rápido
  const uncategorizedMap = new Map(
    uncategorizedCounts.map(item => [item.userId, item._count._all])
  );
  const categorizedMap = new Map(
    categorizedCounts.map(item => [item.userId, item._count._all])
  );

  // Enfileirar jobs em paralelo usando Promise.allSettled
  const enqueuePromises = uniqueUserIds.map(async userId => {
    try {
      const uncategorizedCount = uncategorizedMap.get(userId) || 0;
      const categorizedCountForUser = categorizedMap.get(userId) || 0;

      if (uncategorizedCount > 0) {
        try {
          await inngest.send({
            name: "transaction/categorize.requested",
            data: { userId },
          });
          return {
            success: true,
            userId,
            queued: true,
            uncategorizedCount,
            categorizedCountForUser,
          };
        } catch (inngestError) {
          console.error(
            `❌ Error enqueuing categorization job for user ${userId}:`,
            inngestError instanceof Error
              ? inngestError.message
              : "Unknown error"
          );
          return {
            success: false,
            userId,
            queued: false,
            uncategorizedCount,
            categorizedCountForUser,
            error: inngestError,
          };
        }
      }
      return {
        success: true,
        userId,
        queued: false,
        uncategorizedCount,
        categorizedCountForUser,
      };
    } catch (error) {
      console.error(
        `❌ Error processing user ${userId}:`,
        error instanceof Error ? error.message : "Unknown error"
      );
      const uncategorizedCount = uncategorizedMap.get(userId) || 0;
      const categorizedCountForUser = categorizedMap.get(userId) || 0;
      return {
        success: false,
        userId,
        queued: false,
        uncategorizedCount,
        categorizedCountForUser,
        error,
      };
    }
  });

  // Executar todas as promises em paralelo
  const results = await Promise.allSettled(enqueuePromises);

  // Agregar contadores de forma segura após todas as promises resolverem
  results.forEach(result => {
    if (result.status === "fulfilled") {
      const value = result.value;
      summary.categorizedCount += value.categorizedCountForUser;
      summary.totalTransactions += value.uncategorizedCount;
      if (value.queued) {
        summary.categorizationQueued += 1;
      }
    }
  });

  const duration = Date.now() - startTime;

  console.log(
    `✅ Unified transactions sync completed: ${summary.totalTransactions} transactions processed, ${summary.categorizationQueued} categorization jobs queued, ${summary.usersProcessed} users processed successfully${summary.usersFailed > 0 ? `, ${summary.usersFailed} users failed` : ""}`
  );
  console.log(
    `⏱️  Total sync duration: ${duration}ms (${(duration / 1000).toFixed(1)}s)`
  );

  Sentry.addBreadcrumb({
    category: "sync",
    message: "Unified transactions sync completed",
    level: "info",
    data: {
      totalUsers: uniqueUserIds.length,
      usersProcessed: summary.usersProcessed,
      totalTransactions: summary.totalTransactions,
      categorizationQueued: summary.categorizationQueued,
      duration,
      durationSeconds: (duration / 1000).toFixed(1),
      batchSize: BATCH_SIZE,
    },
  });

  return summary;
}
