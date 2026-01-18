import { inngest } from "@/inngest/client";
import { prisma } from "@/lib/prisma";
import { SyncJobStatus, SyncMode, SyncTrigger } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import { randomUUID } from "node:crypto";

export type EnqueueSyncJobParams = {
  userId: string;
  trigger: SyncTrigger;
};

export type EnqueueSyncJobResult = {
  jobId: string;
  status: SyncJobStatus;
  enqueued: boolean;
};

const pendingLikeStatuses: SyncJobStatus[] = [
  SyncJobStatus.PENDING,
  SyncJobStatus.RUNNING,
];

function logOutcome(
  outcome: "reuse" | "enqueue",
  data: {
    userId: string;
    trigger: SyncTrigger;
    jobId: string;
    status: SyncJobStatus;
  }
) {
  const message =
    outcome === "reuse"
      ? `↪️  Reusing existing sync job ${data.jobId} (${data.status}) for user ${data.userId} [${data.trigger}]`
      : `🚀 Enqueued sync job ${data.jobId} for user ${data.userId} [${data.trigger}]`;

  console.log(message);
  Sentry.addBreadcrumb({
    category: "sync.enqueue",
    level: "info",
    message,
    data: {
      outcome,
      jobId: data.jobId,
      userId: data.userId,
      trigger: data.trigger,
      status: data.status,
    },
  });
}

export async function enqueueSyncJob({
  userId,
  trigger,
}: EnqueueSyncJobParams): Promise<EnqueueSyncJobResult> {
  const dedupeKey = `${userId}:sync`;

  const existing = await prisma.syncJob.findUnique({ where: { dedupeKey } });
  if (existing && pendingLikeStatuses.includes(existing.status)) {
    logOutcome("reuse", {
      userId,
      trigger,
      jobId: existing.id,
      status: existing.status,
    });
    return { jobId: existing.id, status: existing.status, enqueued: false };
  }

  let job;

  try {
    job = existing
      ? await prisma.syncJob.update({
          where: { dedupeKey },
          data: {
            status: SyncJobStatus.PENDING,
            step: null,
            progressPct: 0,
            mode: SyncMode.AUTO,
            trigger,
            message: "Queued",
            error: null,
            meta: {},
            startedAt: null,
            finishedAt: null,
          },
        })
      : await prisma.syncJob.create({
          data: {
            id: randomUUID(),
            userId,
            status: SyncJobStatus.PENDING,
            mode: SyncMode.AUTO,
            trigger,
            dedupeKey,
            message: "Queued",
          },
        });
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      (error as { code?: string }).code === "P2002"
    ) {
      const fallback = await prisma.syncJob.findUnique({
        where: { dedupeKey },
      });
      if (fallback) {
        if (pendingLikeStatuses.includes(fallback.status)) {
          logOutcome("reuse", {
            userId,
            trigger,
            jobId: fallback.id,
            status: fallback.status,
          });
          return {
            jobId: fallback.id,
            status: fallback.status,
            enqueued: false,
          };
        }
        job = await prisma.syncJob.update({
          where: { dedupeKey },
          data: {
            status: SyncJobStatus.PENDING,
            step: null,
            progressPct: 0,
            mode: SyncMode.AUTO,
            trigger,
            message: "Queued",
            error: null,
            meta: {},
            startedAt: null,
            finishedAt: null,
          },
        });
      }
    }
    if (!job) {
      throw error;
    }
  }

  try {
    await inngest.send({
      name: "open-finance/sync.requested",
      data: { jobId: job.id, userId, trigger },
    });
    logOutcome("enqueue", {
      userId,
      trigger,
      jobId: job.id,
      status: SyncJobStatus.PENDING,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to enqueue";
    Sentry.captureException(error, {
      extra: { jobId: job.id, userId, trigger },
    });
    await prisma.syncJob.update({
      where: { id: job.id },
      data: {
        status: SyncJobStatus.ERROR,
        error: message,
      },
    });
    throw error;
  }

  return { jobId: job.id, status: SyncJobStatus.PENDING, enqueued: true };
}
