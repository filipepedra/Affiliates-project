import { inngest } from "../client";
import { syncUserPipeline } from "@/open-finance/syncUserPipeline";
import { prisma } from "@/lib/prisma";
import { SyncJobStatus, SyncTrigger } from "@prisma/client";
import { SyncTelemetry } from "@/lib/telemetry/sync-errors";
import { enqueueConsentReplayIfRequested } from "@/open-finance/consent-replay";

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

    SyncTelemetry.setContextTags({
      jobId,
      userId,
      trigger: trigger ?? SyncTrigger.CLIENT,
    });

    try {
      await syncUserPipeline({
        jobId,
        userId,
        trigger: trigger ?? SyncTrigger.CLIENT,
      });

      return { ok: true };
    } catch (error) {
      SyncTelemetry.captureUserError(
        userId,
        error,
        {
          stage: "inngest-sync-user-failed",
          jobId,
          trigger: trigger ?? SyncTrigger.CLIENT,
        },
        "fatal"
      );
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

        try {
          const replayResult = await enqueueConsentReplayIfRequested({
            jobId,
            userId,
          });
          if (replayResult.requested && replayResult.enqueued) {
            console.info(
              "Consent replay enqueued after sync-user fatal error.",
              {
                userId,
                jobId,
                replayJobId: replayResult.replayJobId,
                status: replayResult.status,
              }
            );
          } else if (replayResult.requested) {
            console.warn(
              "Consent replay requested after sync-user fatal error but enqueue was not performed.",
              {
                userId,
                jobId,
                status: replayResult.status,
              }
            );
          }
        } catch (replayError) {
          SyncTelemetry.captureUserError(
            userId,
            replayError,
            {
              stage: "inngest-sync-user-replay-enqueue-failed",
              jobId,
              trigger: trigger ?? SyncTrigger.CLIENT,
              reason: "consent_authorized_transition",
            },
            "warning"
          );
          console.warn("Failed replay enqueue after sync-user fatal error.", {
            userId,
            jobId,
          });
        }
      } catch (updateError) {
        SyncTelemetry.captureUserError(
          userId,
          updateError,
          {
            stage: "inngest-sync-user-update-job-failed",
            jobId,
          },
          "non-fatal"
        );
      }
      throw error;
    }
  }
);
