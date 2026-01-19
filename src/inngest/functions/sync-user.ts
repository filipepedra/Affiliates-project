import { inngest } from "../client";
import { syncUserPipeline } from "@/open-finance/syncUserPipeline";
import { prisma } from "@/lib/prisma";
import { SyncJobStatus, SyncTrigger } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";

type SyncRequestedEvent = {
  name: "open-finance/sync.requested";
  data: {
    jobId: string;
    userId: string;
    trigger?: SyncTrigger;
  };
};

export const syncUser = inngest.createFunction(
  {
    id: "open-finance-sync-user",
    name: "Open Finance Sync User",
    concurrency: {
      key: "event.data.userId",
      limit: 1,
    },
    retries: 2,
    timeouts: {
      finish: "30m",
    },
  },
  { event: "open-finance/sync.requested" },
  async ({ event }) => {
    const data = (event as SyncRequestedEvent).data;
    const { jobId, userId, trigger } = data;

    Sentry.setTag("sync.jobId", jobId);
    Sentry.setTag("sync.userId", userId);
    Sentry.setTag("sync.trigger", trigger ?? SyncTrigger.CLIENT);

    try {
      await syncUserPipeline({
        jobId,
        userId,
        trigger: trigger ?? SyncTrigger.CLIENT,
      });

      return { ok: true };
    } catch (error) {
      Sentry.captureException(error, {
        extra: { jobId, userId, trigger: trigger ?? SyncTrigger.CLIENT },
      });
      try {
        await prisma.syncJob.update({
          where: { id: jobId },
          data: {
            status: SyncJobStatus.ERROR,
            error: "Falha na sincronização.",
            message: "Sincronização falhou",
            finishedAt: new Date(),
          },
        });
      } catch (updateError) {
        Sentry.captureException(updateError, {
          extra: { jobId, userId },
        });
      }
      throw error;
    }
  }
);
