import type { Prisma } from "@prisma/client";
import { SyncJobStatus, SyncTrigger } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { enqueueSyncJob } from "@/open-finance/enqueue-sync-job";

const ACTIVE_SYNC_JOB_STATUSES = new Set<SyncJobStatus>([
  SyncJobStatus.PENDING,
  SyncJobStatus.RUNNING,
]);
const MAX_CONSENT_SAMPLE_SIZE = 5;
const MAX_META_UPDATE_ATTEMPTS = 3;

type SyncJobMeta = Prisma.JsonObject & {
  consentReplayRequested?: boolean;
  consentReplayRequestedAt?: string;
  consentReplayRequestedCount?: number;
  consentReplayRequestedSample?: string[];
};

export type EnqueueConsentReplayResult = {
  requested: boolean;
  enqueued: boolean;
  status?: SyncJobStatus;
  replayJobId?: string;
};

type ReplayWarningCapture = (
  error: unknown,
  context: { stage: string }
) => void;

type ReplayFinalizationContext = {
  jobId: string;
  userId: string;
  successLabel: string;
  notEnqueuedLabel: string;
  errorLabel: string;
  stage: string;
  captureWarning?: ReplayWarningCapture;
};

function normalizeSyncJobMeta(meta: unknown): SyncJobMeta {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) {
    return {};
  }
  return meta as SyncJobMeta;
}

function isReplayRequested(meta: unknown): boolean {
  return normalizeSyncJobMeta(meta).consentReplayRequested === true;
}

function buildReplayMeta({
  currentMeta,
  transitionCount,
  consentIdsSample,
}: {
  currentMeta: SyncJobMeta;
  transitionCount: number;
  consentIdsSample: string[];
}): SyncJobMeta {
  const currentCountRaw = currentMeta.consentReplayRequestedCount;
  const currentCount =
    typeof currentCountRaw === "number" && Number.isFinite(currentCountRaw)
      ? currentCountRaw
      : 0;
  const normalizedTransitionCount = Number.isFinite(transitionCount)
    ? Math.max(transitionCount, 1)
    : 1;
  const currentSample = Array.isArray(currentMeta.consentReplayRequestedSample)
    ? currentMeta.consentReplayRequestedSample.filter(
        (value): value is string =>
          typeof value === "string" && value.length > 0
      )
    : [];
  const incomingSample = consentIdsSample.filter(
    (value): value is string => typeof value === "string" && value.length > 0
  );
  const mergedSample = [...currentSample, ...incomingSample]
    .filter((value, index, all) => all.indexOf(value) === index)
    .slice(0, MAX_CONSENT_SAMPLE_SIZE);

  return {
    ...currentMeta,
    consentReplayRequested: true,
    consentReplayRequestedAt: new Date().toISOString(),
    consentReplayRequestedCount: currentCount + normalizedTransitionCount,
    consentReplayRequestedSample: mergedSample,
  };
}

export async function requestConsentReplayOnActiveJob({
  jobId,
  transitionCount,
  consentIdsSample,
}: {
  jobId: string;
  transitionCount: number;
  consentIdsSample: string[];
}): Promise<boolean> {
  for (let attempt = 1; attempt <= MAX_META_UPDATE_ATTEMPTS; attempt += 1) {
    const syncJob = await prisma.syncJob.findUnique({
      where: { id: jobId },
      select: {
        id: true,
        status: true,
        meta: true,
        updatedAt: true,
      },
    });

    if (!syncJob || !ACTIVE_SYNC_JOB_STATUSES.has(syncJob.status)) {
      return false;
    }

    const currentMeta = normalizeSyncJobMeta(syncJob.meta);
    const nextMeta = buildReplayMeta({
      currentMeta,
      transitionCount,
      consentIdsSample,
    });
    const updateResult = await prisma.syncJob.updateMany({
      where: {
        id: syncJob.id,
        updatedAt: syncJob.updatedAt,
        status: { in: [SyncJobStatus.PENDING, SyncJobStatus.RUNNING] },
      },
      data: {
        meta: nextMeta,
      },
    });

    if (updateResult.count === 1) {
      return true;
    }
  }

  return false;
}

export async function enqueueConsentReplayIfRequested({
  jobId,
  userId,
}: {
  jobId: string;
  userId: string;
}): Promise<EnqueueConsentReplayResult> {
  const syncJob = await prisma.syncJob.findUnique({
    where: { id: jobId },
    select: {
      meta: true,
    },
  });

  if (!syncJob || !isReplayRequested(syncJob.meta)) {
    return { requested: false, enqueued: false };
  }

  const enqueueResult = await enqueueSyncJob({
    userId,
    trigger: SyncTrigger.CLIENT,
  });

  return {
    requested: true,
    enqueued: enqueueResult.enqueued,
    status: enqueueResult.status,
    replayJobId: enqueueResult.jobId,
  };
}

export async function runConsentReplayAfterSyncFinalization({
  jobId,
  userId,
  successLabel,
  notEnqueuedLabel,
  errorLabel,
  stage,
  captureWarning,
}: ReplayFinalizationContext): Promise<void> {
  try {
    const replayResult = await enqueueConsentReplayIfRequested({
      jobId,
      userId,
    });
    if (replayResult.requested && replayResult.enqueued) {
      console.info(successLabel, {
        userId,
        jobId,
        replayJobId: replayResult.replayJobId,
        status: replayResult.status,
      });
    } else if (replayResult.requested) {
      console.warn(notEnqueuedLabel, {
        userId,
        jobId,
        status: replayResult.status,
      });
    }
  } catch (error) {
    captureWarning?.(error, { stage });
    console.warn(errorLabel, {
      userId,
      jobId,
    });
  }
}
