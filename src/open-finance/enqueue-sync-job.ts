import { inngest } from "@/inngest/client";
import { prisma } from "@/lib/prisma";
import { SyncJobStatus, SyncMode, SyncTrigger, Prisma } from "@prisma/client";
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
  SyncJobStatus.QUEUED,
  SyncJobStatus.PENDING,
  SyncJobStatus.RUNNING,
];

const SERIALIZATION_RETRY_CODES = new Set(["P2034", "40001"]);

async function runSyncJobTransaction<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  retries = 1
): Promise<T> {
  try {
    return await prisma.$transaction(fn, { isolationLevel: "Serializable" });
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (retries > 0 && code && SERIALIZATION_RETRY_CODES.has(code)) {
      return runSyncJobTransaction(fn, retries - 1);
    }
    throw error;
  }
}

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

/**
 * Enqueue or reuse a sync job for a user and trigger background processing.
 *
 * - Reuses an existing queued/pending/running job for the same user.
 * - Resets completed/failed jobs to a clean queued state.
 * - Emits the Inngest event that starts the sync pipeline.
 */
export async function enqueueSyncJob({
  userId,
  trigger,
}: EnqueueSyncJobParams): Promise<EnqueueSyncJobResult> {
  const dedupeKey = `${userId}:sync`;

  const { job, enqueued } = await runSyncJobTransaction(async tx => {
    const existing = await tx.syncJob.findUnique({ where: { dedupeKey } });
    if (existing && pendingLikeStatuses.includes(existing.status)) {
      return { job: existing, enqueued: false };
    }

    if (existing) {
      const updated = await tx.syncJob.update({
        where: { dedupeKey },
        data: {
          status: SyncJobStatus.QUEUED,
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
      return { job: updated, enqueued: true };
    }

    const created = await tx.syncJob.create({
      data: {
        id: randomUUID(),
        userId,
        status: SyncJobStatus.QUEUED,
        mode: SyncMode.AUTO,
        trigger,
        dedupeKey,
        message: "Queued",
      },
    });

    return { job: created, enqueued: true };
  });

  if (!enqueued) {
    logOutcome("reuse", {
      userId,
      trigger,
      jobId: job.id,
      status: job.status,
    });
    return { jobId: job.id, status: job.status, enqueued: false };
  }

  try {
    await inngest.send({
      name: "open-finance/sync.requested",
      data: { jobId: job.id, userId, trigger },
    });
    await prisma.syncJob.update({
      where: { id: job.id },
      data: { status: SyncJobStatus.PENDING },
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
