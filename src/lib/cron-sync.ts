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

export async function performDailyTransactionSync(): Promise<SyncSummary> {
  console.log("🔄 Starting daily transaction sync job (enqueue mode)...");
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
      `📊 Found ${usersWithActiveConsents.length} users with active consents (enqueueing jobs)`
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

            if (!result.enqueued) {
              console.log(
                `⏩ Sync job ${result.jobId} already ${result.status.toLowerCase()} for user ${user.id}`
              );
            }
          } catch (error) {
            syncResults.push({
              userId: user.id,
              userName: user.name,
              success: false,
              error: error instanceof Error ? error.message : "enqueue failed",
            });
            Sentry.captureException(error, { extra: { userId: user.id } });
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
    console.error("❌ Error during daily transaction sync (enqueue):", error);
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
