import { prisma } from "./prisma";
import { accountsApi, creditCardsApi } from "@/open-finance/api";
import { ConsentStatus } from "@prisma/client";
import { AxiosError } from "axios";
import { subDays } from "date-fns";
import { openFinanceTokenManager } from "@/open-finance/openFinanceTokenManager";
import {
  syncAccountTransactionsCore,
  syncCreditCardTransactionsCore,
} from "@/lib/transaction-sync-core";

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

    // 3. Sync transactions for each account using core function
    const accountResults = await Promise.all(
      accountsToSync.map(async account => {
        try {
          const result = await syncAccountTransactionsCore({
            accountId: account.accountId,
            consentId: account.consentId,
            userId: account.userId,
            lastTransactionUpdate: account.lastTransactionUpdate,
            getTransactionsFn: accountsApi.getTransactionsCurrent,
            mode: "bulk",
            categorize: true,
          });

          console.log(
            `✅ Successfully synced ${result.transactionCount} transactions for account ${account.accountId} (${account.userName})`
          );

          return {
            userId: account.userId,
            userName: account.userName,
            accountId: account.accountId,
            success: true,
            transactionCount: result.transactionCount,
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

    // 4. Sync transactions for each credit card using core function
    const creditCardResults = await Promise.all(
      creditCardsToSync.map(async creditCard => {
        try {
          const result = await syncCreditCardTransactionsCore({
            creditCardAccountId: creditCard.creditCardAccountId,
            consentId: creditCard.consentId,
            userId: creditCard.userId,
            lastTransactionUpdate: creditCard.lastTransactionUpdate,
            billIds: creditCard.billIds,
            getTransactionsFn: creditCardsApi.getCurrentTransactions,
            getBillsFn: creditCardsApi.getBills,
            mode: "bulk",
            categorize: true,
          });

          console.log(
            `✅ Successfully synced ${result.transactionCount} transactions for credit card ${creditCard.creditCardAccountId} (${creditCard.userName})`
          );

          return {
            userId: creditCard.userId,
            userName: creditCard.userName,
            creditCardId: creditCard.creditCardAccountId,
            success: true,
            transactionCount: result.transactionCount,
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
      ${creditCardsSuccessCount}/${creditCardsToSync.length} credit cards synced successfully (${creditCardsErrorCount} failed).
      ${totalTransactions.creditCardsTransactions} credit cards transactions and ${totalTransactions.accountsTransactions} accounts transactions.`;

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
    };
  } finally {
    openFinanceTokenManager.cleanupAll();
    console.log("🔄 Open Finance token manager cleaned up");
  }
}
