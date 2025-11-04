import { prisma } from "./prisma";
import { accountsApi, creditCardsApi } from "@/open-finance/api";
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
    }> = [];

    const creditCardsToSync: Array<{
      creditCardAccountId: string;
      userId: string;
      userName: string | null;
      consentId: string;
      userClerkId?: string; // For better logging
      lastTransactionUpdate: Date | null;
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

          if (transactionsAfterLastUpdate.length > 0) {
            // Convert Open Finance format to our format
            const openFinanceTransactions = transactionsAfterLastUpdate.map(
              t => ({
                transactionId: t.transactionId,
                transactionName: t.transactionName,
                amount: parseFloat(t.transactionAmount.amount),
                currency: t.transactionAmount.currency,
                transactionDateTime: t.transactionDateTime,
                creditDebitType: t.creditDebitType,
                completedAuthorisedPaymentType:
                  t.completedAuthorisedPaymentType,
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

            // Use Prisma's createMany to insert new transactions in bulk, skipping duplicates by transactionId
            await prisma.transaction.createMany({
              data: openFinanceTransactions,
              skipDuplicates: true,
            });

            // Update account's last transaction update timestamp
            await prisma.account.update({
              where: { accountId: account.accountId },
              data: { lastTransactionUpdate: new Date() },
            });

            console.log(
              `✅ Successfully synced ${openFinanceTransactions.length} transactions for account ${account.accountId} (${account.userName})`
            );
            return {
              userId: account.userId,
              userName: account.userName,
              accountId: account.accountId,
              success: true,
              transactionCount: openFinanceTransactions.length,
            };
          } else {
            console.log(
              `📭 No new transactions for account ${account.accountId} (${account.userName})`
            );
            return {
              userId: account.userId,
              userName: account.userName,
              accountId: account.accountId,
              success: true,
              transactionCount: 0,
            };
          }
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

          if (creditCardTransactionsAfterLastUpdate.length > 0) {
            // Convert Open Finance format to our format
            const openFinanceCreditCardTransactions =
              creditCardTransactionsAfterLastUpdate.map(t => ({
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
                transactionalAdditionalInfo:
                  t.transactionalAdditionalInfo || null,
                paymentType: t.paymentType as CreditCardTransactionPaymentType,
                feeType: t.feeType as CreditCardTransactionFeeType,
                feeTypeAdditionalInfo: t.feeTypeAdditionalInfo || null,
                otherCreditsType:
                  t.otherCreditsType as CreditCardTransactionOtherCreditsType,
                otherCreditsAdditionalInfo:
                  t.otherCreditsAdditionalInfo || null,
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
              }));

            // Use Prisma's createMany to insert new transactions in bulk, skipping duplicates by transactionId
            await prisma.creditCardTransaction.createMany({
              data: openFinanceCreditCardTransactions,
              skipDuplicates: true,
            });

            // Update credit card's last transaction update timestamp
            await prisma.creditCard.update({
              where: { creditCardAccountId: creditCard.creditCardAccountId },
              data: { lastTransactionUpdate: new Date() },
            });

            console.log(
              `✅ Successfully synced ${openFinanceCreditCardTransactions.length} transactions for credit card ${creditCard.creditCardAccountId} (${creditCard.userName})`
            );
            return {
              userId: creditCard.userId,
              userName: creditCard.userName,
              creditCardId: creditCard.creditCardAccountId,
              success: true,
              transactionCount: openFinanceCreditCardTransactions.length,
            };
          } else {
            console.log(
              `📭 No new transactions for credit card ${creditCard.creditCardAccountId} (${creditCard.userName})`
            );
            return {
              userId: creditCard.userId,
              userName: creditCard.userName,
              creditCardId: creditCard.creditCardAccountId,
              success: true,
              transactionCount: 0,
            };
          }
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
      ${creditCardsSuccessCount}/${creditCardsToSync.length} credit cards synced successfully (${creditCardsErrorCount} failed).
      ${totalTransactions.creditCardsTransactions} credit cards transactions and ${totalTransactions.accountsTransactions} accounts transactions.`;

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

    console.log(message);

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

export async function syncUnifiedTransactionsForUsers(
  userIds: string[]
): Promise<UnifiedTransactionsSyncSummary> {
  const uniqueUserIds = Array.from(new Set(userIds));

  const summary: UnifiedTransactionsSyncSummary = {
    usersProcessed: 0,
    totalTransactions: 0,
    categorizationQueued: 0,
    usersFailed: 0,
    errors: [],
  };

  if (uniqueUserIds.length === 0) {
    return summary;
  }

  console.log(
    `🔄 Starting unified transactions sync for ${uniqueUserIds.length} users`
  );

  for (const userId of uniqueUserIds) {
    try {
      const result = await syncNewUnifiedTransactionsWithoutCategories(userId);

      summary.totalTransactions += result.totalProcessed ?? 0;

      if (result.needsCategorization) {
        await inngest.send({
          name: "transaction/categorize.requested",
          data: { userId },
        });

        summary.categorizationQueued += 1;

        console.log(
          `📤 Categorization job queued for user ${userId} (${result.uncategorizedCount || 0} transactions)`
        );
      }

      // Only increment usersProcessed after all operations succeed
      summary.usersProcessed += 1;
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unknown error during unified sync";

      summary.usersFailed += 1;
      summary.errors.push({ userId, error: message });

      console.error(
        `❌ Failed to sync unified transactions for user ${userId}:`,
        message
      );
    }
  }

  console.log(
    `✅ Unified transactions sync completed: ${summary.totalTransactions} transactions processed, ${summary.categorizationQueued} categorization jobs queued, ${summary.usersProcessed} users processed successfully${summary.usersFailed > 0 ? `, ${summary.usersFailed} users failed` : ""}`
  );

  return summary;
}
