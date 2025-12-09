import { prisma } from "./prisma";
import { ConsentStatus, SyncMode, SyncTrigger } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import { enqueueSyncJob } from "@/open-finance/enqueue-sync-job";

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

const logTags =
  "action=enqueue trigger=cron mode=INCREMENTAL scope=open_finance";

export async function enqueueDailyOpenFinanceSync(): Promise<SyncSummary> {
  console.log(
    `🔄 ${logTags} starting daily Open Finance sync enqueue job...`
  );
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
              mode: SyncMode.INCREMENTAL,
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
              extra: { userId: user.id, tags: logTags },
            });
            console.error(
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
    console.error(`❌ ${logTags} fatal error while enqueueing daily job:`, error);
    Sentry.captureException(error);
    return {
      status: "error",
      duration: `${Date.now() - startTime}ms`,
      results: syncResults,
      message: error instanceof Error ? error.message : "Unknown error",
      usersWithNewTransactions: [],
    };
  }
}
