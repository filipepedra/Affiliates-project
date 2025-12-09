import { inngest } from "../client";
import { syncUserPipeline } from "@/open-finance/syncUserPipeline";
import { SyncMode, SyncTrigger } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";

type SyncRequestedEvent = {
  name: "open-finance/sync.requested";
  data: {
    jobId: string;
    userId: string;
    mode?: SyncMode;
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
  },
  { event: "open-finance/sync.requested" },
  async ({ event }) => {
    const data = (event as SyncRequestedEvent).data;
    const { jobId, userId, mode, trigger } = data;

    Sentry.setTag("sync.jobId", jobId);
    Sentry.setTag("sync.userId", userId);
    Sentry.setTag("sync.mode", mode ?? SyncMode.AUTO);
    Sentry.setTag("sync.trigger", trigger ?? SyncTrigger.CLIENT);

    await syncUserPipeline({
      jobId,
      userId,
      mode: mode ?? SyncMode.AUTO,
      trigger: trigger ?? SyncTrigger.CLIENT,
    });

    return { ok: true };
  }
);
