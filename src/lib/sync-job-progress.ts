import { Prisma, SyncJobStatus } from "@prisma/client";
import type { CategorizationPhase } from "@/types/sync";
import { readCategorizationTotal } from "@/lib/sync-job-meta";

const CATEGORIZATION_STEP = "categorization-enqueued";
const CATEGORIZATION_PHASE_ONE_LABEL = "Categorizando transações...";
const CATEGORIZATION_PHASE_TWO_LABEL = "Analisando transações...";
const CATEGORIZATION_PROGRESS_START = 61;
const CATEGORIZATION_PROGRESS_MAX = 99;
const CATEGORIZATION_PROGRESS_PROJECTED_SPAN =
  CATEGORIZATION_PROGRESS_MAX - CATEGORIZATION_PROGRESS_START;
const CATEGORIZATION_PHASE_SPLIT_PROGRESS = 80;

// These are UX projection milestones and intentionally differ from the
// pipeline's persisted STEP_PROGRESS values.
const STEP_PROGRESS_TARGETS: Record<string, number> = {
  consents: 0,
  resources: 10,
  "accounts-details": 20,
  "accounts-balance": 27,
  "account-transactions": 33,
  "credit-cards-details": 40,
  bills: 45,
  "credit-cards-limits": 50,
  "card-transactions": 55,
  unified: 60,
};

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
  categorizationPhase: CategorizationPhase | null;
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

function getCategorizationProgressPct(
  total: number,
  remaining: number
): number {
  // Ensure safeTotal >= 1 to avoid division by zero when totals are absent or inconsistent.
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

function getCategorizationPhase(progressPct: number): CategorizationPhase {
  if (progressPct <= CATEGORIZATION_PHASE_SPLIT_PROGRESS) {
    return "categorizing";
  }

  return "analyzing";
}

function getCategorizationLabel(phase: CategorizationPhase) {
  if (phase === "categorizing") {
    return CATEGORIZATION_PHASE_ONE_LABEL;
  }

  return CATEGORIZATION_PHASE_TWO_LABEL;
}

function getProjectedProgressByStep(step: string | null, fallback: number) {
  if (!step) return fallback;
  const projected = STEP_PROGRESS_TARGETS[step];
  return typeof projected === "number" ? projected : fallback;
}

export function projectSyncJobForClient({
  job,
  remainingCategorizationCount,
}: ProjectSyncJobInput): ProjectedSyncJob {
  const projectedStepProgress = getProjectedProgressByStep(
    job.step,
    job.progressPct
  );

  if (job.step !== CATEGORIZATION_STEP) {
    return {
      status: job.status,
      step: job.step,
      progressPct:
        job.status === SyncJobStatus.SUCCESS ? 100 : projectedStepProgress,
      message: job.message,
      categorizationPhase: null,
    };
  }

  if (
    job.status === SyncJobStatus.ERROR ||
    job.status === SyncJobStatus.CANCELED ||
    job.status === SyncJobStatus.SUCCESS
  ) {
    return {
      status: job.status,
      step: job.step,
      progressPct:
        job.status === SyncJobStatus.SUCCESS ? 100 : projectedStepProgress,
      message: job.message,
      categorizationPhase: null,
    };
  }

  if (job.status !== SyncJobStatus.RUNNING) {
    return {
      status: job.status,
      step: job.step,
      progressPct: projectedStepProgress,
      message: job.message,
      categorizationPhase: null,
    };
  }

  if (remainingCategorizationCount <= 0) {
    return {
      status: job.status,
      step: job.step,
      progressPct: 100,
      message: job.message,
      categorizationPhase: null,
    };
  }

  const categorizationTotal =
    readCategorizationTotal(job.meta) ?? remainingCategorizationCount;
  const projectedCategorizationProgress = getCategorizationProgressPct(
    categorizationTotal,
    remainingCategorizationCount
  );
  const categorizationPhase = getCategorizationPhase(
    projectedCategorizationProgress
  );

  return {
    status: SyncJobStatus.RUNNING,
    step: job.step,
    progressPct: projectedCategorizationProgress,
    message: getCategorizationLabel(categorizationPhase),
    categorizationPhase,
  };
}
