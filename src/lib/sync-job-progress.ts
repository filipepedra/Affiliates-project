import { Prisma, SyncJobStatus } from "@prisma/client";

const CATEGORIZATION_STEP = "categorization-enqueued";
const CATEGORIZATION_LABEL = "Categorizando transações...";
const CATEGORIZATION_PROGRESS_START = 90;
const CATEGORIZATION_PROGRESS_MAX = 99;
const CATEGORIZATION_PROGRESS_PROJECTED_SPAN = 10;

type SyncJobLike = {
  status: SyncJobStatus;
  step: string | null;
  progressPct: number;
  message: string | null;
  meta: unknown;
};

type ProjectSyncJobInput = {
  job: SyncJobLike;
  remainingCategorizationCount: number;
};

type ProjectedSyncJob = {
  status: SyncJobStatus;
  step: string | null;
  progressPct: number;
  message: string | null;
};

export function getUncategorizedTransactionsWhere(
  userId: string
): Prisma.UnifiedTransactionsWhereInput {
  return {
    userId,
    category: null,
    isInvestment: false,
    sameHolder: false,
    isBillPayment: false,
  };
}

function readCategorizationRetriesExhausted(meta: unknown): boolean {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return false;
  const raw = (meta as Record<string, unknown>).categorizationRetriesExhausted;
  if (typeof raw === "boolean") return raw;
  return false;
}

function readCategorizationTotal(meta: unknown): number | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const raw = (meta as Record<string, unknown>).categorizationTotal;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return null;
  return Math.floor(raw);
}

function getCategorizationProgressPct(
  total: number,
  remaining: number
): number {
  const safeTotal = Math.max(total, remaining, 1);
  const ratio = (safeTotal - remaining) / safeTotal;
  const projected = Math.round(
    CATEGORIZATION_PROGRESS_START +
      ratio * CATEGORIZATION_PROGRESS_PROJECTED_SPAN
  );
  return Math.min(
    CATEGORIZATION_PROGRESS_MAX,
    Math.max(CATEGORIZATION_PROGRESS_START, projected)
  );
}

export function projectSyncJobForClient({
  job,
  remainingCategorizationCount,
}: ProjectSyncJobInput): ProjectedSyncJob {
  if (job.step !== CATEGORIZATION_STEP) {
    return {
      status: job.status,
      step: job.step,
      progressPct: job.progressPct,
      message: job.message,
    };
  }

  if (
    job.status === SyncJobStatus.ERROR ||
    job.status === SyncJobStatus.CANCELED
  ) {
    return {
      status: job.status,
      step: job.step,
      progressPct: job.progressPct,
      message: job.message,
    };
  }

  if (remainingCategorizationCount <= 0) {
    return {
      status: job.status,
      step: job.step,
      progressPct: 100,
      message: job.message,
    };
  }

  if (readCategorizationRetriesExhausted(job.meta)) {
    return {
      status: job.status,
      step: job.step,
      progressPct: 100,
      message: job.message,
    };
  }

  const categorizationTotal =
    readCategorizationTotal(job.meta) ?? remainingCategorizationCount;

  return {
    status: SyncJobStatus.RUNNING,
    step: job.step,
    progressPct: getCategorizationProgressPct(
      categorizationTotal,
      remainingCategorizationCount
    ),
    message: CATEGORIZATION_LABEL,
  };
}
