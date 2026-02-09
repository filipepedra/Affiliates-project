import { prisma } from "./prisma";
import { ConsentStatus, SyncJobStatus, SyncTrigger } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import { enqueueSyncJob } from "@/open-finance/enqueue-sync-job";
import { syncNewUnifiedTransactionsWithoutCategories } from "@/lib/sync-new-unified-transactions";

export interface SyncResult {
  userId: string;
  userName: string | null;
  success: boolean;
  error?: string;
}

export interface SyncSummary {
  status: "completed" | "error";
  duration: string;
  results: SyncResult[];
  message?: string;
  usersWithNewTransactions: string[];
}

export interface UnifiedTransactionsSyncSummary {
  usersProcessed: number;
  totalTransactions: number;
  newTransactionsInserted: number;
  categorizedCount: number;
  categorizationQueued: number;
  usersFailed: number;
  errors: { userId: string; error: string }[];
}

const logTags = "action=enqueue trigger=cron scope=open_finance";
const STALE_SYNC_THRESHOLD_MS = 30 * 60 * 1000;
const STALE_PENDING_THRESHOLD_MS = 60 * 60 * 1000;

export async function markStaleSyncJobs() {
  const staleSince = new Date(Date.now() - STALE_SYNC_THRESHOLD_MS);
  const stalePendingSince = new Date(Date.now() - STALE_PENDING_THRESHOLD_MS);
  const finishedAt = new Date();

  const runningResult = await prisma.syncJob.updateMany({
    where: {
      status: SyncJobStatus.RUNNING,
      finishedAt: null,
      updatedAt: { lt: staleSince },
    },
    data: {
      status: SyncJobStatus.ERROR,
      error: "Sincronização expirou após 30 minutos sem atualização.",
      message: "Sincronização expirada",
      finishedAt,
    },
  });

  const pendingResult = await prisma.syncJob.updateMany({
    where: {
      status: { in: [SyncJobStatus.QUEUED, SyncJobStatus.PENDING] },
      finishedAt: null,
      createdAt: { lt: stalePendingSince },
    },
    data: {
      status: SyncJobStatus.ERROR,
      error: "Sincronização expirada sem início após 1 hora.",
      message: "Sincronização expirada",
      finishedAt,
    },
  });

  const totalUpdated = runningResult.count + pendingResult.count;
  if (totalUpdated > 0) {
    console.warn(
      `⚠️ ${logTags} stale sync jobs marked as ERROR count=${totalUpdated}`
    );
  }

  return {
    updated: totalUpdated,
    staleSince,
    stalePendingSince,
  };
}

export async function enqueueDailyOpenFinanceSync(): Promise<SyncSummary> {
  console.log(`🔄 ${logTags} starting daily Open Finance sync enqueue job...`);
  const startTime = Date.now();
  const syncResults: SyncResult[] = [];

  try {
    const usersWithActiveConsents = await prisma.user.findMany({
      where: {
        consents: {
          some: {
            status: ConsentStatus.AUTHORISED,
          },
        },
      },
      select: { id: true, name: true, createdAt: true },
    });

    console.log(
      `📊 ${logTags} users=${usersWithActiveConsents.length} active consents found; enqueueing jobs`
    );

    // Batch enqueue to avoid spikes
    const BATCH_SIZE = 20;
    for (let i = 0; i < usersWithActiveConsents.length; i += BATCH_SIZE) {
      const batch = usersWithActiveConsents.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async user => {
          try {
            const result = await enqueueSyncJob({
              userId: user.id,
              trigger: SyncTrigger.CRON,
            });

            syncResults.push({
              userId: user.id,
              userName: user.name,
              success: true,
            });

            console.log(
              `✅ ${logTags} user=${user.id} enqueued=${result.enqueued} job=${result.jobId} status=${result.status}`
            );
          } catch (error) {
            syncResults.push({
              userId: user.id,
              userName: user.name,
              success: false,
              error: error instanceof Error ? error.message : "enqueue failed",
            });
            Sentry.captureException(error, {
              level: "warning",
              tags: {
                domain: "sync",
                stage: "enqueueDailyOpenFinanceSync.user",
                severity: "non-fatal",
              },
              extra: { userId: user.id, logTags },
            });
            console.debug(
              `❌ ${logTags} user=${user.id} enqueue failed:`,
              error
            );
          }
        })
      );
    }

    return {
      status: "completed",
      duration: `${Date.now() - startTime}ms`,
      results: syncResults,
      message: "Jobs enqueued",
      usersWithNewTransactions: [],
    };
  } catch (error) {
    console.error(
      `❌ ${logTags} fatal error while enqueueing daily job:`,
      error
    );
    Sentry.captureException(error, {
      level: "error",
      tags: {
        domain: "sync",
        stage: "enqueueDailyOpenFinanceSync.fatal",
        severity: "fatal",
      },
      extra: { logTags },
    });
    return {
      status: "error",
      duration: `${Date.now() - startTime}ms`,
      results: syncResults,
      message: error instanceof Error ? error.message : "Unknown error",
      usersWithNewTransactions: [],
    };
  }
}

export async function syncUnifiedTransactionsForUsers(
  userIds: string[]
): Promise<UnifiedTransactionsSyncSummary> {
  const summary: UnifiedTransactionsSyncSummary = {
    usersProcessed: 0,
    totalTransactions: 0,
    newTransactionsInserted: 0,
    categorizedCount: 0,
    categorizationQueued: 0,
    usersFailed: 0,
    errors: [],
  };

  for (const userId of userIds) {
    try {
      const result = await syncNewUnifiedTransactionsWithoutCategories(userId);
      const totalProcessed = result.totalProcessed ?? 0;
      summary.usersProcessed += 1;
      summary.totalTransactions += totalProcessed;
      summary.newTransactionsInserted += totalProcessed;
      if (result.needsCategorization) {
        summary.categorizationQueued += 1;
      }
    } catch (error) {
      summary.usersFailed += 1;
      summary.errors.push({
        userId,
        error: error instanceof Error ? error.message : "Unknown error",
      });
      Sentry.captureException(error, {
        level: "warning",
        tags: {
          domain: "sync",
          stage: "syncUnifiedTransactionsForUsers",
          severity: "non-fatal",
        },
        extra: {
          userId,
          logTags,
        },
      });
    }
  }

  return summary;
}
