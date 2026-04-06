import { SyncJobStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { SyncTelemetry } from "@/lib/telemetry/sync-errors";

const DEV_PENDING_OR_QUEUED_STALE_THRESHOLD_MS = 90 * 1000;
const PENDING_OR_QUEUED_STALE_THRESHOLD_MS = 10 * 60 * 1000;
const RUNNING_STALE_THRESHOLD_MS = 35 * 60 * 1000;

const STALE_PENDING_OR_QUEUED_ERROR =
  "Sincronização não iniciou no tempo esperado.";
const STALE_PENDING_OR_QUEUED_MESSAGE =
  "Sincronização parada sem iniciar. Tente novamente.";
const STALE_RUNNING_ERROR =
  "Sincronização ficou sem progresso por muito tempo.";
const STALE_RUNNING_MESSAGE = "Sincronização parada. Tente novamente.";

type SyncJobWatchdogJob = {
  id: string;
  userId: string;
  status: SyncJobStatus;
  updatedAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  error: string | null;
  message: string | null;
};

type StaleSyncJobResolution = {
  error: string;
  message: string;
  reason: "pending_or_queued_timeout" | "running_timeout";
};

function getPendingOrQueuedThresholdMs() {
  return process.env.NODE_ENV === "development"
    ? DEV_PENDING_OR_QUEUED_STALE_THRESHOLD_MS
    : PENDING_OR_QUEUED_STALE_THRESHOLD_MS;
}

function resolveStaleSyncJob(
  job: SyncJobWatchdogJob,
  nowMs: number
): StaleSyncJobResolution | null {
  if (job.finishedAt) return null;
  const updatedAtMs =
    job.updatedAt instanceof Date ? job.updatedAt.getTime() : Number.NaN;
  if (!Number.isFinite(updatedAtMs)) {
    return null;
  }

  if (
    job.status === SyncJobStatus.QUEUED ||
    job.status === SyncJobStatus.PENDING
  ) {
    if (job.startedAt) return null;
    const staleAfterMs = getPendingOrQueuedThresholdMs();
    const ageMs = nowMs - updatedAtMs;
    if (ageMs >= staleAfterMs) {
      return {
        error: STALE_PENDING_OR_QUEUED_ERROR,
        message: STALE_PENDING_OR_QUEUED_MESSAGE,
        reason: "pending_or_queued_timeout",
      };
    }
    return null;
  }

  if (job.status !== SyncJobStatus.RUNNING) {
    return null;
  }

  const runningAgeMs = nowMs - updatedAtMs;
  if (runningAgeMs >= RUNNING_STALE_THRESHOLD_MS) {
    return {
      error: STALE_RUNNING_ERROR,
      message: STALE_RUNNING_MESSAGE,
      reason: "running_timeout",
    };
  }
  return null;
}

export async function resolveSyncJobWatchdog<T extends SyncJobWatchdogJob>(
  job: T
): Promise<T> {
  const staleResolution = resolveStaleSyncJob(job, Date.now());
  if (!staleResolution) {
    return job;
  }

  const now = new Date();
  const updateResult = await prisma.syncJob.updateMany({
    where: {
      id: job.id,
      status: job.status,
      updatedAt: job.updatedAt,
      finishedAt: null,
    },
    data: {
      status: SyncJobStatus.ERROR,
      error: staleResolution.error,
      message: staleResolution.message,
      finishedAt: now,
    },
  });

  if (updateResult.count === 0) {
    return job;
  }

  console.warn(
    `[sync-watchdog] job=${job.id} status=${job.status} marked=ERROR reason=${staleResolution.reason}`
  );
  SyncTelemetry.captureUserError(
    job.userId,
    staleResolution.error,
    {
      stage: "sync-watchdog.mark-stale-job",
      jobId: job.id,
      previousStatus: job.status,
      reason: staleResolution.reason,
    },
    "warning"
  );

  return {
    ...job,
    status: SyncJobStatus.ERROR,
    error: staleResolution.error,
    message: staleResolution.message,
    finishedAt: now,
    updatedAt: now,
  };
}
