import { inngest } from "@/inngest/client";
import { prisma } from "@/lib/prisma";
import { SyncJobStatus, SyncMode, SyncTrigger, Prisma } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import { randomUUID } from "node:crypto";
import { SyncTelemetry } from "@/lib/telemetry/sync-errors";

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
const PENDING_STALE_THRESHOLD_MS = 5 * 60 * 1000;
const SYNC_WORKER_FINISH_TIMEOUT_MS = 30 * 60 * 1000;
const RUNNING_STALE_BUFFER_MS = 5 * 60 * 1000;
const RUNNING_STALE_THRESHOLD_MS =
  SYNC_WORKER_FINISH_TIMEOUT_MS + RUNNING_STALE_BUFFER_MS;

const SERIALIZATION_RETRY_CODES = new Set(["P2034", "40001"]);
const ENQUEUE_RETRY_DELAYS_MS = [200, 600, 1200];

async function runSyncJobTransaction<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  retries = 1,
  attempt = 0
): Promise<T> {
  try {
    return await prisma.$transaction(fn, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (retries > 0 && code && SERIALIZATION_RETRY_CODES.has(code)) {
      const delayMs = 100 * 2 ** attempt + Math.random() * 50;
      await new Promise(resolve => setTimeout(resolve, delayMs));
      return runSyncJobTransaction(fn, retries - 1, attempt + 1);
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

async function sendInngestWithRetry(payload: {
  name: string;
  data: { jobId: string; userId: string; trigger: SyncTrigger };
}) {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < ENQUEUE_RETRY_DELAYS_MS.length; attempt++) {
    try {
      await inngest.send(payload);
      return { ok: true, attempts: attempt + 1 };
    } catch (error) {
      lastError = error;
      if (attempt < ENQUEUE_RETRY_DELAYS_MS.length - 1) {
        const delayMs = ENQUEUE_RETRY_DELAYS_MS[attempt];
        await new Promise(resolve => setTimeout(resolve, delayMs));
      }
    }
  }
  return {
    ok: false,
    error: lastError,
    attempts: ENQUEUE_RETRY_DELAYS_MS.length,
  };
}

function isStalePendingJob(
  existing: {
    status: SyncJobStatus;
    startedAt: Date | null;
    updatedAt: Date;
  },
  nowMs: number
) {
  if (existing.status !== SyncJobStatus.PENDING) return false;
  if (existing.startedAt) return false;
  const updatedAtMs = existing.updatedAt.getTime();
  return nowMs - updatedAtMs >= PENDING_STALE_THRESHOLD_MS;
}

function isStaleRunningJob(
  existing: {
    status: SyncJobStatus;
    updatedAt: Date;
  },
  nowMs: number
) {
  if (existing.status !== SyncJobStatus.RUNNING) return false;
  const updatedAtMs = existing.updatedAt.getTime();
  return nowMs - updatedAtMs >= RUNNING_STALE_THRESHOLD_MS;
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
  const nowMs = Date.now();

  const { job, enqueued } = await runSyncJobTransaction(async tx => {
    const existing = await tx.syncJob.findUnique({ where: { dedupeKey } });
    if (
      existing &&
      pendingLikeStatuses.includes(existing.status) &&
      !isStalePendingJob(existing, nowMs) &&
      !isStaleRunningJob(existing, nowMs)
    ) {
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

  const sendResult = await sendInngestWithRetry({
    name: "open-finance/sync.requested",
    data: { jobId: job.id, userId, trigger },
  });

  if (sendResult.ok) {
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
    return { jobId: job.id, status: SyncJobStatus.PENDING, enqueued: true };
  }

  const errorMessage =
    sendResult.error instanceof Error
      ? sendResult.error.message
      : "Failed to enqueue";
  console.warn(
    `⚠️  Enqueue failed after ${sendResult.attempts} attempts for job ${job.id}: ${errorMessage}`
  );
  SyncTelemetry.captureUserError(
    userId,
    sendResult.error,
    {
      stage: "enqueueSyncJob.sendInngestWithRetry",
      jobId: job.id,
      trigger,
      attempts: sendResult.attempts,
    },
    "non-fatal"
  );
  await prisma.syncJob.update({
    where: { id: job.id },
    data: {
      status: SyncJobStatus.QUEUED,
      message: "Aguardando envio para processamento.",
      error: null,
    },
  });

  return { jobId: job.id, status: SyncJobStatus.QUEUED, enqueued: false };
}
