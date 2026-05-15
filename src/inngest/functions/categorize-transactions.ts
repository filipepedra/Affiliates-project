import * as Sentry from "@sentry/nextjs";
import { inngest } from "../client";

type SeverityTag = "fatal" | "non-fatal" | "warning";
const SENTRY_LEVEL_BY_SEVERITY: Record<
  SeverityTag,
  "error" | "warning" | "info" | "debug"
> = {
  fatal: "error",
  "non-fatal": "warning",
  warning: "warning",
};
import { prisma } from "@/lib/prisma";
import { enqueueFinancialSnapshotRebuildNonFatal } from "@/lib/financial-snapshot/build-snapshot-triggers";
import {
  categorizeTransactionsBatch,
  type RetryableLLMFailureDetail,
} from "@/lib/transactions/categorization/transaction-categorization-with-cache";
import {
  normalizeRetryableFailureReason,
  sanitizeMessageForLogs,
  type RetryableLLMFailureReason,
} from "@/lib/transactions/categorization/categorization-utils";
import { normalizeCategoryForStorage } from "@/lib/categories/category-display";
import { parsePositiveIntEnv } from "@/lib/env-utils";
import { LLMCategorizationError } from "@/lib/errors/llm-categorization-error";
import { runConsentReplayAfterSyncFinalization } from "@/open-finance/consent-replay";
import {
  normalizeSyncJobMeta as normalizeSyncJobMetaRecord,
  SYNC_FAILURE_REASON_AUTHORISED_CONSENT_WITH_ZERO_RESOURCES,
  type SyncJobMeta,
} from "@/open-finance/sync-job-meta";

const CHUNK_SIZE = parsePositiveIntEnv(
  process.env.CATEGORIZATION_CHUNK_SIZE,
  10
);
const TIME_BUDGET_MS = parsePositiveIntEnv(
  process.env.CATEGORIZATION_TIME_BUDGET_MS,
  540000
);
const MAX_CONCURRENT_LIMIT = 20;
const MAX_WORKER_CONCURRENCY_LIMIT = 20;
const CONCURRENT_LIMIT = Math.min(
  parsePositiveIntEnv(process.env.CATEGORIZATION_CONCURRENT_LIMIT, 4),
  MAX_CONCURRENT_LIMIT
);
// Keep the default at 5 so the worker stays within the current Inngest plan limit.
const WORKER_CONCURRENCY_LIMIT = Math.min(
  parsePositiveIntEnv(process.env.CATEGORIZATION_WORKER_CONCURRENCY_LIMIT, 5),
  MAX_WORKER_CONCURRENCY_LIMIT
);
const CATEGORY_UPDATE_CONCURRENCY = 3;
const FANOUT_LIMIT = 200; // Máximo de transações buscadas por fanout
const FANOUT_FETCH_LIMIT = FANOUT_LIMIT + 1;
export const MAX_FANOUT_PAGES = 10; // Limitar profundidade do fanout por execução
export const MAX_CHUNK_RETRIES = 2;
const MAX_SYNC_JOB_FINALIZATION_ATTEMPTS = 3;
const CATEGORIZATION_ERROR_MESSAGE =
  "A categorização das transações falhou. Tente sincronizar novamente.";
const SYNC_ERROR_MESSAGE_AUTHORISED_CONSENT_WITH_ZERO_RESOURCES =
  "Não encontramos contas ou cartões disponíveis nos consentimentos autorizados. Reconecte sua instituição e tente sincronizar novamente.";
const FAILURE_REASON_PRIORITY = [
  "quota_exceeded",
  "rate_limited",
  "timeout",
  "provider_unavailable",
] as const;
type RetryableFailureReason = RetryableLLMFailureReason;
type VelocityFailureReasonTag =
  | "rate_limited"
  | "quota_exceeded"
  | "timeout"
  | "none";
const MAX_FAILURE_SAMPLE_SIZE = 3;
const MAX_TRANSACTION_ID_SAMPLE_SIZE = 5;
const MAX_LOG_MESSAGE_LENGTH = 220;
const ROLLBACK_VELOCITY_FAILURE_REASONS = new Set<RetryableFailureReason>([
  "rate_limited",
  "quota_exceeded",
  "timeout",
]);
const VELOCITY_FAILURE_REASON_NONE = "none";
const CATEGORIZATION_RUNTIME_CONFIG = {
  chunkSize: CHUNK_SIZE,
  timeBudgetMs: TIME_BUDGET_MS,
  llmConcurrentLimit: CONCURRENT_LIMIT,
  workerConcurrencyLimit: WORKER_CONCURRENCY_LIMIT,
} as const;
let hasLoggedRuntimeConfig = false;

type RetryableFailureReasonCounts = Partial<
  Record<RetryableFailureReason, number>
>;

const truncateForLogs = (
  value: string | undefined,
  maxLength = MAX_LOG_MESSAGE_LENGTH
): string | undefined => {
  return sanitizeMessageForLogs(value, maxLength);
};

function getVelocityFailureReasonTag(
  llmErrorReason?: RetryableFailureReason
): VelocityFailureReasonTag {
  if (!llmErrorReason) {
    return VELOCITY_FAILURE_REASON_NONE;
  }
  if (!ROLLBACK_VELOCITY_FAILURE_REASONS.has(llmErrorReason)) {
    return VELOCITY_FAILURE_REASON_NONE;
  }
  return llmErrorReason as Extract<
    RetryableFailureReason,
    "rate_limited" | "quota_exceeded" | "timeout"
  >;
}

export interface FanoutRecord {
  id: string;
  transactionId: string;
}

export interface FanoutPlan {
  transactionIds: string[];
  unifiedTransactionIds: string[];
  chunks: string[][];
  hasMore: boolean;
  nextCursorId?: string;
  enqueuedCount: number;
}

export function planFanoutPage({
  fetched,
  limit,
  chunkSize,
}: {
  fetched: FanoutRecord[];
  limit: number;
  chunkSize: number;
}): FanoutPlan {
  const enqueuedBatch = fetched.slice(0, limit);
  const transactionIds = enqueuedBatch.map(record => record.transactionId);
  const unifiedTransactionIds = enqueuedBatch.map(record => record.id);
  const chunks: string[][] = [];
  for (let i = 0; i < unifiedTransactionIds.length; i += chunkSize) {
    chunks.push(unifiedTransactionIds.slice(i, i + chunkSize));
  }
  const hasMore = fetched.length > limit;
  const nextCursorId = enqueuedBatch.length
    ? enqueuedBatch[enqueuedBatch.length - 1].id
    : undefined;
  return {
    transactionIds,
    unifiedTransactionIds,
    chunks,
    hasMore,
    nextCursorId,
    enqueuedCount: unifiedTransactionIds.length,
  };
}

export function getFanoutPageCount(pageCount?: number): number {
  return (pageCount ?? 0) + 1;
}

export function shouldEnqueueNextFanoutPage({
  hasMore,
  nextCursorId,
  currentPage,
  maxPages,
}: {
  hasMore: boolean;
  nextCursorId?: string;
  currentPage: number;
  maxPages: number;
}): boolean {
  return Boolean(hasMore && nextCursorId && currentPage < maxPages);
}

export interface CategorizeChunkDeps {
  prisma: typeof prisma;
  categorizeTransactionsBatch: typeof categorizeTransactionsBatch;
  timeBudgetMs: number;
}

export interface CategorizeChunkResult {
  categorized: number;
  hasMore: boolean;
  remainingCount: number;
  totalInChunk: number;
  remainingIds: string[];
  remainingIdKind?: "unifiedTransactionId" | "transactionId";
}

export interface ChunkRetryDeps {
  sleep: (label: string, duration: string) => Promise<void>;
  enqueueRemaining: (payload: CategorizeChunkPayload) => Promise<unknown>;
  finalizeAsError: (params: {
    userId: string;
    jobId?: string;
    syncRunId?: string;
    reason: CategorizationFailureReason;
    remainingCount: number;
  }) => Promise<void>;
}

type ChunkRetryOutcome = "no_remaining" | "reenqueued" | "finalized_error";

interface CategorizeRequestedPayload {
  userId: string;
  jobId?: string;
  syncRunId?: string;
  cursorId?: string;
  pageCount?: number;
}

interface CategorizeChunkPayload {
  userId: string;
  jobId?: string;
  syncRunId?: string;
  /** UnifiedTransactions.id values. Preferred for account-scoped identity. */
  unifiedTransactionIds?: string[];
  /** Legacy provider transaction IDs. Kept only for in-flight/backward-compatible events. */
  transactionIds?: string[];
  retryCount?: number;
}

function buildCategorizationFingerprint(parts: Array<string | number | null>) {
  return ["categorization", ...parts.map(part => String(part ?? "none"))];
}

function getUncategorizedCategorizationWhere(userId: string) {
  return {
    userId,
    category: null,
    isInvestment: false,
    sameHolder: false,
    isBillPayment: false,
  };
}

type CategorizationFailureReason =
  | "retries_exhausted"
  | "fanout_pagination_cap_reached"
  | "chunk_worker_failed";

type SyncJobMetaLike = SyncJobMeta & {
  categorizationFailureReason?: CategorizationFailureReason;
  categorizationFailedAt?: string;
  categorizationRemainingAfterRetries?: number;
};

type CategorizationFailureMeta = Pick<
  SyncJobMetaLike,
  | "categorizationFailureReason"
  | "categorizationFailedAt"
  | "categorizationRemainingAfterRetries"
>;

function readSyncRunId(meta: unknown): string | null {
  const raw = (normalizeSyncJobMetaRecord(meta) as SyncJobMetaLike).syncRunId;
  return typeof raw === "string" && raw.length > 0 ? raw : null;
}

function buildCategorizationFailureMeta({
  reason,
  remainingCount,
}: {
  reason: CategorizationFailureReason;
  remainingCount: number;
}): CategorizationFailureMeta {
  return {
    categorizationFailureReason: reason,
    categorizationFailedAt: new Date().toISOString(),
    categorizationRemainingAfterRetries: remainingCount,
  };
}

export async function finalizeSyncJobIfCategorizationCompleted({
  userId,
  jobId,
  syncRunId,
}: {
  userId: string;
  jobId?: string;
  syncRunId?: string;
}) {
  if (!jobId || !syncRunId) {
    Sentry.captureMessage("categorization success finalization skipped", {
      level: SENTRY_LEVEL_BY_SEVERITY.warning,
      tags: { "categorization.scope": "finalize-success" },
      extra: { userId, jobId: jobId ?? null, syncRunId: syncRunId ?? null },
    });
    console.warn(
      `Skipping sync job SUCCESS finalization for user ${userId}: missing jobId or syncRunId.`
    );
    return false;
  }

  const remainingCount = await prisma.unifiedTransactions.count({
    where: getUncategorizedCategorizationWhere(userId),
  });
  if (remainingCount > 0) return false;

  try {
    for (
      let attempt = 1;
      attempt <= MAX_SYNC_JOB_FINALIZATION_ATTEMPTS;
      attempt += 1
    ) {
      const syncJob = await prisma.syncJob.findUnique({
        where: { id: jobId },
        select: {
          id: true,
          status: true,
          step: true,
          meta: true,
          updatedAt: true,
        },
      });

      if (!syncJob || syncJob.step !== "categorization-enqueued") {
        return false;
      }
      const currentRunId = readSyncRunId(syncJob.meta);
      if (currentRunId !== syncRunId) {
        return false;
      }
      if (syncJob.status === "ERROR" || syncJob.status === "CANCELED") {
        return false;
      }

      const currentMeta = normalizeSyncJobMetaRecord(
        syncJob.meta
      ) as SyncJobMetaLike;
      const isAuthorisedConsentZeroResourcesFailure =
        currentMeta.degradedAuthorisedZeroResourcesDetected === true ||
        currentMeta.syncFailureReason ===
          SYNC_FAILURE_REASON_AUTHORISED_CONSENT_WITH_ZERO_RESOURCES;
      if (
        syncJob.status === "SUCCESS" &&
        !isAuthorisedConsentZeroResourcesFailure
      ) {
        return true;
      }
      if (
        syncJob.status !== "RUNNING" &&
        syncJob.status !== "PENDING" &&
        !(
          isAuthorisedConsentZeroResourcesFailure &&
          syncJob.status === "SUCCESS"
        )
      ) {
        return false;
      }
      const replayLabels = isAuthorisedConsentZeroResourcesFailure
        ? {
            successLabel: "Consent replay enqueued after degraded sync ERROR.",
            notEnqueuedLabel:
              "Consent replay requested after degraded sync ERROR but enqueue was not performed.",
            errorLabel:
              "Failed replay enqueue after degraded sync ERROR finalization.",
            stage: "categorization.finalize-degraded-error.replay" as const,
          }
        : {
            successLabel: "Consent replay enqueued after sync SUCCESS.",
            notEnqueuedLabel:
              "Consent replay requested after sync SUCCESS but enqueue was not performed.",
            errorLabel:
              "Failed replay enqueue after sync SUCCESS finalization.",
            stage: "categorization.finalize-success.replay" as const,
          };

      const updateResult = await prisma.syncJob.updateMany({
        where: {
          id: syncJob.id,
          updatedAt: syncJob.updatedAt,
          step: "categorization-enqueued",
          status: isAuthorisedConsentZeroResourcesFailure
            ? { in: ["RUNNING", "PENDING", "SUCCESS"] }
            : { in: ["RUNNING", "PENDING"] },
        },
        data: isAuthorisedConsentZeroResourcesFailure
          ? {
              status: "ERROR",
              progressPct: 100,
              message:
                SYNC_ERROR_MESSAGE_AUTHORISED_CONSENT_WITH_ZERO_RESOURCES,
              error: SYNC_ERROR_MESSAGE_AUTHORISED_CONSENT_WITH_ZERO_RESOURCES,
              finishedAt: new Date(),
              meta: {
                ...currentMeta,
                syncFailureReason:
                  SYNC_FAILURE_REASON_AUTHORISED_CONSENT_WITH_ZERO_RESOURCES,
              },
            }
          : {
              status: "SUCCESS",
              progressPct: 100,
              message: "Sync completed",
              error: null,
              finishedAt: new Date(),
            },
      });

      if (updateResult.count === 1) {
        if (isAuthorisedConsentZeroResourcesFailure) {
          Sentry.captureMessage("sync finalization degraded to ERROR", {
            level: SENTRY_LEVEL_BY_SEVERITY.warning,
            tags: {
              domain: "sync",
              stage: "categorization.finalize-degraded-error",
              reason:
                SYNC_FAILURE_REASON_AUTHORISED_CONSENT_WITH_ZERO_RESOURCES,
            },
            extra: {
              userId,
              jobId: syncJob.id,
              authorisedConsentsCount:
                currentMeta.degradedAuthorisedZeroResourcesConsentsCount ??
                null,
              resourcesAvailableAccounts:
                currentMeta.degradedAuthorisedZeroResourcesResourcesAvailableAccounts ??
                null,
              resourcesAvailableCards:
                currentMeta.degradedAuthorisedZeroResourcesResourcesAvailableCards ??
                null,
              accountsTotalForWork:
                currentMeta.degradedAuthorisedZeroResourcesAccountsTotalForWork ??
                null,
              creditCardsTotalForWork:
                currentMeta.degradedAuthorisedZeroResourcesCreditCardsTotalForWork ??
                null,
            },
          });
          console.warn(
            "Finalizing sync job as ERROR due to degraded zero-resources condition",
            {
              userId,
              jobId: syncJob.id,
              reason:
                SYNC_FAILURE_REASON_AUTHORISED_CONSENT_WITH_ZERO_RESOURCES,
              authorisedConsentsCount:
                currentMeta.degradedAuthorisedZeroResourcesConsentsCount ??
                null,
              resourcesAvailableAccounts:
                currentMeta.degradedAuthorisedZeroResourcesResourcesAvailableAccounts ??
                null,
              resourcesAvailableCards:
                currentMeta.degradedAuthorisedZeroResourcesResourcesAvailableCards ??
                null,
              accountsTotalForWork:
                currentMeta.degradedAuthorisedZeroResourcesAccountsTotalForWork ??
                null,
              creditCardsTotalForWork:
                currentMeta.degradedAuthorisedZeroResourcesCreditCardsTotalForWork ??
                null,
            }
          );
        }

        await runConsentReplayAfterSyncFinalization({
          jobId: syncJob.id,
          userId,
          successLabel: replayLabels.successLabel,
          notEnqueuedLabel: replayLabels.notEnqueuedLabel,
          errorLabel: replayLabels.errorLabel,
          stage: replayLabels.stage,
          captureWarning: error => {
            Sentry.captureException(error, {
              level: SENTRY_LEVEL_BY_SEVERITY.warning,
              tags: {
                domain: "sync",
                stage: replayLabels.stage,
                reason: "consent_authorized_transition",
              },
              extra: { userId, jobId: syncJob.id },
            });
          },
        });
        try {
          await enqueueFinancialSnapshotRebuildNonFatal(
            {
              userId,
              reason: "sync_completed",
            },
            {
              stage: "categorization.finalize-success.snapshot-rebuild",
              jobId: syncJob.id,
              syncRunId,
            }
          );
        } catch {
          // snapshot rebuild is non-fatal; finalization succeeds regardless
        }
        return true;
      }
    }
  } catch (error) {
    Sentry.captureException(error, {
      tags: { "categorization.scope": "finalize-success" },
      extra: { userId },
    });
    console.error(`Failed to finalize sync job as SUCCESS for user ${userId}.`);
  }

  return false;
}

export async function finalizeSyncJobAsCategorizationError({
  userId,
  jobId,
  syncRunId,
  reason,
  remainingCount,
}: {
  userId: string;
  jobId?: string;
  syncRunId?: string;
  reason: CategorizationFailureReason;
  remainingCount: number;
}) {
  if (!jobId || !syncRunId) {
    Sentry.captureMessage("categorization error finalization skipped", {
      level: SENTRY_LEVEL_BY_SEVERITY.warning,
      tags: { "categorization.scope": "finalize-error" },
      extra: { userId, jobId: jobId ?? null, syncRunId: syncRunId ?? null },
    });
    console.warn(
      `Skipping sync job ERROR finalization for user ${userId}: missing jobId or syncRunId.`
    );
    return false;
  }

  try {
    for (
      let attempt = 1;
      attempt <= MAX_SYNC_JOB_FINALIZATION_ATTEMPTS;
      attempt += 1
    ) {
      const syncJob = await prisma.syncJob.findUnique({
        where: { id: jobId },
        select: {
          id: true,
          status: true,
          step: true,
          meta: true,
          updatedAt: true,
        },
      });

      if (!syncJob || syncJob.step !== "categorization-enqueued") {
        return false;
      }
      const currentRunId = readSyncRunId(syncJob.meta);
      if (currentRunId !== syncRunId) {
        return false;
      }
      if (syncJob.status === "ERROR" || syncJob.status === "CANCELED") {
        return false;
      }

      const currentMeta = normalizeSyncJobMetaRecord(
        syncJob.meta
      ) as SyncJobMetaLike;
      const updateResult = await prisma.syncJob.updateMany({
        where: {
          id: syncJob.id,
          updatedAt: syncJob.updatedAt,
          step: "categorization-enqueued",
          status: { in: ["RUNNING", "PENDING", "SUCCESS"] },
        },
        data: {
          status: "ERROR",
          progressPct: 100,
          message: CATEGORIZATION_ERROR_MESSAGE,
          error: CATEGORIZATION_ERROR_MESSAGE,
          finishedAt: new Date(),
          meta: {
            ...currentMeta,
            ...buildCategorizationFailureMeta({ reason, remainingCount }),
          },
        },
      });

      if (updateResult.count === 1) {
        await runConsentReplayAfterSyncFinalization({
          jobId: syncJob.id,
          userId,
          successLabel: "Consent replay enqueued after sync ERROR.",
          notEnqueuedLabel:
            "Consent replay requested after sync ERROR but enqueue was not performed.",
          errorLabel: "Failed replay enqueue after sync ERROR finalization.",
          stage: "categorization.finalize-error.replay",
          captureWarning: error => {
            Sentry.captureException(error, {
              level: SENTRY_LEVEL_BY_SEVERITY.warning,
              tags: {
                domain: "sync",
                stage: "categorization.finalize-error.replay",
                reason: "consent_authorized_transition",
              },
              extra: { userId, jobId: syncJob.id },
            });
          },
        });
        return true;
      }
    }

    Sentry.captureMessage("categorization error finalization conflict", {
      level: SENTRY_LEVEL_BY_SEVERITY.warning,
      tags: { "categorization.scope": "chunk" },
      extra: { userId, remainingCount, reason },
    });
    console.warn(
      `Could not finalize sync job as ERROR for user ${userId} due to concurrent updates.`
    );
  } catch (error) {
    Sentry.captureException(error, {
      tags: { "categorization.scope": "finalize-error" },
      extra: { userId, remainingCount, reason },
    });
    console.error(
      `Failed to finalize sync job as ERROR for user ${userId}.`,
      error
    );
  }

  return false;
}

export const categorizeUncategorizedTransactionsFanout = inngest.createFunction(
  {
    id: "categorize-uncategorized-transactions-fanout",
    name: "Categorization Orchestrator",
    retries: 3,
    concurrency: {
      limit: 1,
      key: "event.data.userId",
    },
  },
  { event: "transaction/categorize.requested" },
  async ({ event, step }) => {
    const { userId, jobId, syncRunId, cursorId, pageCount } =
      event.data as CategorizeRequestedPayload;
    const currentPage = getFanoutPageCount(pageCount);

    try {
      const fetchedUncategorized = await step.run(
        "fetch-uncategorized",
        async () =>
          prisma.unifiedTransactions.findMany({
            where: {
              userId,
              category: null,
              isInvestment: false,
              sameHolder: false,
              isBillPayment: false,
            },
            orderBy: [{ transactionDateTime: "desc" }, { id: "desc" }],
            take: FANOUT_FETCH_LIMIT,
            ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
            select: { id: true, transactionId: true },
          })
      );

      const fanoutPlan = planFanoutPage({
        fetched: fetchedUncategorized,
        limit: FANOUT_LIMIT,
        chunkSize: CHUNK_SIZE,
      });

      console.log(
        `📦 Fanout: fetched ${fetchedUncategorized.length} uncategorized transactions for user ${userId}${cursorId ? ` (cursorId=${cursorId})` : ""} and enqueuing ${fanoutPlan.enqueuedCount}`
      );

      if (fanoutPlan.enqueuedCount === 0) {
        await step.run("finalize-sync-success", async () => {
          await finalizeSyncJobIfCategorizationCompleted({
            userId,
            jobId,
            syncRunId,
          });
        });
        console.log(
          `✅ Todas as transações já foram categorizadas para usuário ${userId}`
        );
        return { enqueued: 0, hasMore: false };
      }

      await step.run("enqueue-chunks", async () => {
        await inngest.send(
          fanoutPlan.chunks.map(chunk => ({
            name: "transaction/categorize.chunk",
            data: { userId, jobId, syncRunId, unifiedTransactionIds: chunk },
          }))
        );
        const fanoutMetrics = {
          userId,
          chunks: fanoutPlan.chunks.length,
          transactions: fanoutPlan.unifiedTransactionIds.length,
          hasNextPage: fanoutPlan.hasMore,
        };
        console.info("[Fanout Metrics]", fanoutMetrics);
        Sentry.addBreadcrumb({
          category: "categorization.fanout",
          message: "queued chunk events",
          level: "info",
          data: fanoutMetrics,
        });
      });

      console.log(
        `🚀 Fanout: enqueued ${fanoutPlan.chunks.length} chunks (${fanoutPlan.unifiedTransactionIds.length} transactions) for user ${userId}`
      );

      const shouldEnqueueNextPage = shouldEnqueueNextFanoutPage({
        hasMore: fanoutPlan.hasMore,
        nextCursorId: fanoutPlan.nextCursorId,
        currentPage,
        maxPages: MAX_FANOUT_PAGES,
      });

      if (shouldEnqueueNextPage) {
        await step.run("enqueue-next-page", async () => {
          await inngest.send({
            name: "transaction/categorize.requested",
            data: {
              userId,
              jobId,
              syncRunId,
              cursorId: fanoutPlan.nextCursorId,
              pageCount: currentPage,
            },
          });
        });
      } else if (fanoutPlan.hasMore && fanoutPlan.nextCursorId) {
        console.warn(
          `⚠️ Fanout pagination cap reached for user ${userId} (page=${currentPage}, max=${MAX_FANOUT_PAGES}).`
        );
        await step.run("finalize-sync-error-fanout-cap", async () => {
          const remainingCount = await prisma.unifiedTransactions.count({
            where: getUncategorizedCategorizationWhere(userId),
          });
          await finalizeSyncJobAsCategorizationError({
            userId,
            jobId,
            syncRunId,
            reason: "fanout_pagination_cap_reached",
            remainingCount,
          });
        });
      }

      return {
        enqueued: fanoutPlan.enqueuedCount,
        hasMore: shouldEnqueueNextPage,
      };
    } catch (error) {
      // We capture context-rich diagnostics here, then rethrow so Inngest can
      // keep the run status/retry semantics. If platform-level capture is also
      // enabled, deduplication should rely on tags/fingerprint.
      Sentry.captureException(error, {
        level: SENTRY_LEVEL_BY_SEVERITY.fatal,
        fingerprint: buildCategorizationFingerprint([
          "orchestrator-fatal",
          userId,
          cursorId ?? "initial",
          currentPage,
        ]),
        tags: {
          domain: "categorization",
          stage: "orchestrator",
          severity: "fatal",
          dedupe_key: "orchestrator-fatal",
          velocity_failure_reason: VELOCITY_FAILURE_REASON_NONE,
        },
        extra: {
          userId,
          cursorId,
          currentPage,
          ...CATEGORIZATION_RUNTIME_CONFIG,
        },
      });
      throw error;
    }
  }
);

export async function categorizeChunkBody(
  {
    userId,
    unifiedTransactionIds,
    transactionIds,
  }: {
    userId: string;
    unifiedTransactionIds?: string[];
    transactionIds?: string[];
  },
  deps: CategorizeChunkDeps
): Promise<CategorizeChunkResult> {
  const usesUnifiedTransactionIds = Boolean(unifiedTransactionIds?.length);
  const chunkIdentifiers = unifiedTransactionIds ?? transactionIds;
  const remainingIdKind = usesUnifiedTransactionIds
    ? "unifiedTransactionId"
    : "transactionId";

  if (!chunkIdentifiers?.length) {
    console.log(
      `Chunk vazio recebido para usuário ${userId}; nada para categorizar.`
    );
    return {
      categorized: 0,
      hasMore: false,
      remainingCount: 0,
      totalInChunk: 0,
      remainingIds: [],
    };
  }

  try {
    // Buscar transações específicas do chunk (evita duplicidade entre chunks)
    const uncategorized = await deps.prisma.unifiedTransactions.findMany({
      where: {
        userId,
        ...(usesUnifiedTransactionIds
          ? { id: { in: chunkIdentifiers } }
          : { transactionId: { in: chunkIdentifiers } }),
        category: null,
        isInvestment: false,
        sameHolder: false,
        isBillPayment: false,
      },
    });

    if (uncategorized.length === 0) {
      console.log(
        `✅ Nenhuma transação pendente no chunk para usuário ${userId}`
      );
      return {
        categorized: 0,
        hasMore: false,
        remainingCount: 0,
        totalInChunk: 0,
        remainingIds: [],
      };
    }

    console.log(
      `🏷️ Categorizando ${uncategorized.length} transações (chunk) para usuário ${userId}...`
    );

    // Log IDs das transações sendo processadas para diagnóstico
    const chunkTransactionIds = uncategorized.map(tx => tx.transactionId);
    console.log(
      `📋 IDs das transações neste chunk: ${chunkTransactionIds
        .slice(0, 5)
        .join(
          ", "
        )}${chunkTransactionIds.length > 5 ? `... (+${chunkTransactionIds.length - 5} mais)` : ""}`
    );

    // Categorizar este chunk. The categorizer returns maps keyed by transactionId,
    // so for the account-scoped path we pass UnifiedTransactions.id as the opaque
    // transaction identifier and persist results by that same row id.
    const categorizationInput = usesUnifiedTransactionIds
      ? uncategorized.map(tx => ({ ...tx, transactionId: tx.id }))
      : uncategorized;
    const categorizationResult = await deps.categorizeTransactionsBatch(
      categorizationInput,
      {
        verbose: true,
        timeBudgetMs: deps.timeBudgetMs,
        concurrentLimit: CONCURRENT_LIMIT,
        throwOnLLMError: true,
      }
    );
    const processedTransactionIds = new Set(
      categorizationResult.meta?.processedTransactionIds ?? []
    );
    const failedTransactionIds = new Set(
      categorizationResult.meta?.failedTransactionIds ?? []
    );
    const failedTransactionReasons =
      categorizationResult.meta?.failedTransactionReasons ?? {};
    const failedTransactionDetails =
      categorizationResult.meta?.failedTransactionDetails ?? {};
    const failedReasonCounts = categorizationResult.meta?.failedReasonCounts;
    const timeBudgetExceeded =
      categorizationResult.meta?.timeBudgetExceeded ?? false;

    // ========== BATCH UPDATES: Agrupar por categoria e atualizar em batch ==========
    const updatesByCategory = new Map<string, string[]>();
    const uncategorizedInChunk: string[] = [];
    const failureReasonCounts = new Map<string, number>();
    const failureReasonSamples = new Map<string, string[]>();

    uncategorized.forEach(tx => {
      const categorizationKey = usesUnifiedTransactionIds
        ? tx.id
        : tx.transactionId;
      const category = categorizationResult.categoryMap.get(categorizationKey);
      if (category) {
        const normalizedCategory = normalizeCategoryForStorage(category);
        if (!updatesByCategory.has(normalizedCategory)) {
          updatesByCategory.set(normalizedCategory, []);
        }
        updatesByCategory.get(normalizedCategory)!.push(categorizationKey);
      } else {
        // Registrar transações que não foram categorizadas
        const wasProcessed = processedTransactionIds.has(categorizationKey);
        const hasRetryableError = failedTransactionIds.has(categorizationKey);
        const retryableReason = failedTransactionReasons[categorizationKey];
        const reason = hasRetryableError
          ? (retryableReason ?? "llm_retryable_error")
          : !wasProcessed && timeBudgetExceeded
            ? "time_budget_exceeded"
            : wasProcessed
              ? "no_category"
              : "not_processed";
        failureReasonCounts.set(
          reason,
          (failureReasonCounts.get(reason) ?? 0) + 1
        );
        const samples = failureReasonSamples.get(reason) ?? [];
        if (samples.length < 5) {
          samples.push(categorizationKey);
          failureReasonSamples.set(reason, samples);
        }
        uncategorizedInChunk.push(categorizationKey);
      }
    });

    // Processar updates em batch, limitando a simultaneidade para evitar pico de conexões
    const categories = Array.from(updatesByCategory.entries());
    let updated = 0;

    for (let i = 0; i < categories.length; i += CATEGORY_UPDATE_CONCURRENCY) {
      const batch = categories.slice(i, i + CATEGORY_UPDATE_CONCURRENCY);
      await Promise.all(
        batch.map(([category, identifiers]) =>
          deps.prisma.unifiedTransactions.updateMany({
            where: {
              userId,
              ...(usesUnifiedTransactionIds
                ? { id: { in: identifiers } }
                : { transactionId: { in: identifiers } }),
            },
            data: { category },
          })
        )
      );
      // Atualiza o contador de forma segura após o batch ser concluído
      updated += batch.reduce((acc, [, ids]) => acc + ids.length, 0);
    }

    console.log(`✅ ${updated} transactions categorized in this chunk`);

    // Log transações que não foram categorizadas para diagnóstico
    if (uncategorizedInChunk.length > 0) {
      const reasonSummary = Array.from(failureReasonCounts.entries())
        .map(([reason, count]) => `${reason}=${count}`)
        .join(", ");
      console.log(
        `${uncategorizedInChunk.length} transações não foram categorizadas neste chunk (${reasonSummary}): ${uncategorizedInChunk
          .slice(0, 5)
          .join(
            ", "
          )}${uncategorizedInChunk.length > 5 ? `... (+${uncategorizedInChunk.length - 5} mais)` : ""}`
      );
      failureReasonSamples.forEach((samples, reason) => {
        console.log(`   ↳ ${reason} sample: ${samples.join(", ")}`);
      });
    }

    if (failedTransactionIds.size > 0) {
      const resolvedFailedReasonCounts: RetryableFailureReasonCounts =
        failedReasonCounts && Object.keys(failedReasonCounts).length > 0
          ? Object.entries(
              failedReasonCounts
            ).reduce<RetryableFailureReasonCounts>((acc, [reason, count]) => {
              if (typeof count !== "number" || count <= 0) {
                return acc;
              }
              const normalizedReason = normalizeRetryableFailureReason(reason);
              acc[normalizedReason] = (acc[normalizedReason] ?? 0) + count;
              return acc;
            }, {})
          : Object.values(
              failedTransactionReasons
            ).reduce<RetryableFailureReasonCounts>((acc, reason) => {
              const normalizedReason = normalizeRetryableFailureReason(reason);
              acc[normalizedReason] = (acc[normalizedReason] ?? 0) + 1;
              return acc;
            }, {});

      const dominantReason = FAILURE_REASON_PRIORITY.reduce<
        (typeof FAILURE_REASON_PRIORITY)[number] | null
      >((current, reason) => {
        const reasonCount = resolvedFailedReasonCounts[reason] ?? 0;
        const currentCount = current
          ? (resolvedFailedReasonCounts[current] ?? 0)
          : 0;
        return reasonCount > currentCount ? reason : current;
      }, null);
      const failureReason: RetryableFailureReason =
        dominantReason ?? "llm_retryable_error";
      const reasonSummary = Object.entries(resolvedFailedReasonCounts)
        .filter(([, count]) => typeof count === "number" && count > 0)
        .map(([reason, count]) => `${reason}=${count}`)
        .join(", ");
      const retryableFailureSamples = Array.from(failedTransactionIds)
        .slice(0, MAX_FAILURE_SAMPLE_SIZE)
        .map(transactionId => {
          const details: RetryableLLMFailureDetail | undefined =
            failedTransactionDetails[transactionId];
          const reason = normalizeRetryableFailureReason(
            failedTransactionReasons[transactionId] ??
              details?.reason ??
              failureReason
          );
          return {
            transactionId,
            reason,
            llmReason: details?.llmReason,
            errorName: details?.errorName,
            errorMessage: details?.errorMessage,
          };
        });
      const sampleSummary = retryableFailureSamples
        .map(sample => {
          const parts = [
            `${sample.transactionId}[${sample.reason}]`,
            sample.llmReason ? `llmReason=${sample.llmReason}` : null,
            sample.errorName ? `error=${sample.errorName}` : null,
            sample.errorMessage ? `msg="${sample.errorMessage}"` : null,
          ].filter(Boolean);
          return parts.join(" ");
        })
        .join(" | ");
      const messageParts = [
        `Retryable LLM failures in chunk (${failedTransactionIds.size}/${uncategorized.length} transactions)`,
        `dominantReason=${failureReason}`,
        `reasonBreakdown=${reasonSummary || "unknown"}`,
        sampleSummary ? `sample=${sampleSummary}` : null,
      ].filter(Boolean);
      console.warn(
        `[INNGEST_CHUNK_RETRYABLE] Preserving partial chunk success and scheduling retries`,
        {
          userId,
          chunkTransactionCount: uncategorized.length,
          failedTransactionCount: failedTransactionIds.size,
          dominantReason: failureReason,
          reasonBreakdown: resolvedFailedReasonCounts,
        }
      );
      Sentry.captureMessage("categorization chunk retryable failures", {
        level: SENTRY_LEVEL_BY_SEVERITY.warning,
        tags: {
          domain: "categorization",
          stage: "categorizeChunkBody",
          severity: "warning",
          dedupe_key: "chunk-retryable",
          llm_error_reason: failureReason,
          velocity_failure_reason: getVelocityFailureReasonTag(failureReason),
        },
        extra: {
          userId,
          chunkTransactionCount: uncategorized.length,
          failedTransactionCount: failedTransactionIds.size,
          dominantReason: failureReason,
          reasonBreakdown: resolvedFailedReasonCounts,
          retryableFailureSamples,
          // Keep sample summaries in extra only; avoid promoting them to indexed event fields.
          message: messageParts.join("; "),
          ...CATEGORIZATION_RUNTIME_CONFIG,
        },
      });
    }
    // ==============================================================================

    // Retryable LLM failures are already represented in uncategorizedInChunk.
    // Keep a single source of truth for retry payload.
    const remainingIds = uncategorizedInChunk;

    // Verificar se ainda há mais transações para processar (sem usar count)
    return {
      categorized: updated,
      hasMore: false,
      remainingCount: remainingIds.length,
      totalInChunk: uncategorized.length,
      remainingIds,
      remainingIdKind,
    };
  } catch (error) {
    const captured = error instanceof Error ? error : new Error(String(error));
    const isLLMCategorizationError =
      captured instanceof LLMCategorizationError ||
      captured.name === "LLMCategorizationError";
    const llmErrorReason =
      captured instanceof LLMCategorizationError && captured.reason
        ? normalizeRetryableFailureReason(captured.reason)
        : undefined;
    const llmErrorDetails =
      captured instanceof LLMCategorizationError ? captured.details : undefined;
    const llmOriginalError =
      captured instanceof LLMCategorizationError
        ? captured.originalError
        : null;
    const chunkTransactionSample = chunkIdentifiers
      .slice(0, MAX_TRANSACTION_ID_SAMPLE_SIZE)
      .join(", ");
    Sentry.addBreadcrumb({
      category: "categorization",
      message: "categorizeChunkBody failed",
      level: "error",
      data: {
        userId,
        transactionCount: chunkIdentifiers.length,
        llmErrorReason: llmErrorReason ?? "none",
      },
    });
    const baseChunkErrorContext = {
      userId,
      transactionCount: chunkIdentifiers.length,
      chunkTransactionSample,
      errorName: captured.name,
      errorMessage: truncateForLogs(captured.message),
    };
    if (isLLMCategorizationError) {
      console.error(
        `[INNGEST_CHUNK_ERROR] LLM failure while processing chunk`,
        {
          ...baseChunkErrorContext,
          llmErrorReason: llmErrorReason ?? "unknown",
          llmRetryable:
            captured instanceof LLMCategorizationError
              ? captured.retryable
              : true,
          llmErrorDetails,
          originalErrorName: llmOriginalError?.name,
          originalErrorMessage: truncateForLogs(llmOriginalError?.message),
          errorStack: captured.stack,
          originalErrorStack: llmOriginalError?.stack,
        }
      );
    } else {
      console.error(
        `[INNGEST_CHUNK_ERROR] Unexpected failure while processing chunk`,
        {
          ...baseChunkErrorContext,
          errorStack: captured.stack,
        }
      );
    }
    Sentry.captureException(captured, {
      level: SENTRY_LEVEL_BY_SEVERITY.fatal,
      fingerprint: buildCategorizationFingerprint([
        "chunk-fatal",
        userId,
        chunkIdentifiers.length,
      ]),
      tags: {
        domain: "categorization",
        stage: "categorizeChunkBody",
        severity: "fatal",
        dedupe_key: "chunk-fatal",
        llm_error_reason: llmErrorReason ?? "none",
        velocity_failure_reason: getVelocityFailureReasonTag(llmErrorReason),
      },
      extra: {
        userId,
        transactionCount: chunkIdentifiers.length,
        chunkTransactionSample,
        llmErrorReason,
        llmErrorDetails,
        originalErrorName: llmOriginalError?.name ?? null,
        originalErrorMessage:
          truncateForLogs(llmOriginalError?.message) ?? null,
        ...CATEGORIZATION_RUNTIME_CONFIG,
      },
    });
    throw captured;
  }
}

export async function handleChunkRetries(
  {
    userId,
    jobId,
    syncRunId,
    remainingIds,
    remainingIdKind = "transactionId",
    retryCount,
  }: {
    userId: string;
    jobId?: string;
    syncRunId?: string;
    remainingIds?: string[];
    remainingIdKind?: "unifiedTransactionId" | "transactionId";
    retryCount?: number;
  },
  deps: ChunkRetryDeps
): Promise<ChunkRetryOutcome> {
  if (!remainingIds?.length) {
    return "no_remaining";
  }

  const effectiveRetryCount = retryCount ?? 0;
  if (effectiveRetryCount < MAX_CHUNK_RETRIES) {
    const nextRetry = effectiveRetryCount + 1;
    const backoffSeconds = Math.min(30, 5 * 2 ** (nextRetry - 1));
    await deps.sleep(`reenqueue-backoff-${nextRetry}`, `${backoffSeconds}s`);
    await deps.enqueueRemaining({
      userId,
      ...(jobId ? { jobId } : {}),
      ...(syncRunId ? { syncRunId } : {}),
      ...(remainingIdKind === "unifiedTransactionId"
        ? { unifiedTransactionIds: remainingIds }
        : { transactionIds: remainingIds }),
      retryCount: nextRetry,
    });
    console.log(
      `🔁 Reenqueued ${remainingIds.length} remaining transactions for user ${userId} (retry ${nextRetry}/${MAX_CHUNK_RETRIES}, backoff ${backoffSeconds}s)`
    );
    return "reenqueued";
  } else {
    Sentry.captureMessage("categorization chunk retries exhausted", {
      level: SENTRY_LEVEL_BY_SEVERITY.warning,
      fingerprint: ["categorization", "retry-exhausted"],
      tags: {
        domain: "categorization",
        stage: "retry-exhausted",
        severity: "warning",
        velocity_failure_reason: "retries_exhausted",
      },
      extra: {
        userId,
        retryCount: effectiveRetryCount,
        remainingCount: remainingIds.length,
        ...CATEGORIZATION_RUNTIME_CONFIG,
      },
    });
    console.error(
      `[INNGEST_CHUNK_RETRY_EXHAUSTED] Skipping remaining transactions after retries`,
      {
        userId,
        remainingCount: remainingIds.length,
        retryCount: effectiveRetryCount,
        maxRetries: MAX_CHUNK_RETRIES,
      }
    );
    await deps.finalizeAsError({
      userId,
      ...(jobId ? { jobId } : {}),
      ...(syncRunId ? { syncRunId } : {}),
      reason: "retries_exhausted",
      remainingCount: remainingIds.length,
    });
    return "finalized_error";
  }
}

export const categorizeUncategorizedTransactions = inngest.createFunction(
  {
    id: "categorize-uncategorized-transactions",
    name: "Categorization Chunk Worker",
    retries: 3,
    concurrency: {
      limit: WORKER_CONCURRENCY_LIMIT,
      key: "event.data.userId",
    },
  },
  { event: "transaction/categorize.chunk" },
  async ({ event, step }) => {
    const {
      userId,
      jobId,
      syncRunId,
      unifiedTransactionIds,
      transactionIds,
      retryCount,
    } = event.data as CategorizeChunkPayload;
    if (!hasLoggedRuntimeConfig) {
      console.info(
        "[Categorization Runtime Config]",
        CATEGORIZATION_RUNTIME_CONFIG
      );
      hasLoggedRuntimeConfig = true;
    }

    return executeCategorizationChunkWorker(
      {
        userId,
        jobId,
        syncRunId,
        unifiedTransactionIds,
        transactionIds,
        retryCount,
      },
      {
        runStep: (label, fn) => step.run(label, fn),
        sleepStep: (label, duration) => step.sleep(label, duration),
        sendChunkEvent: payload =>
          inngest.send({
            name: "transaction/categorize.chunk",
            data: payload,
          }),
        categorizeChunk: args =>
          categorizeChunkBody(args, {
            prisma,
            categorizeTransactionsBatch,
            timeBudgetMs: TIME_BUDGET_MS,
          }),
        finalizeSuccess: finalizeSyncJobIfCategorizationCompleted,
        finalizeError: finalizeSyncJobAsCategorizationError,
        countRemaining: userId =>
          prisma.unifiedTransactions.count({
            where: getUncategorizedCategorizationWhere(userId),
          }),
      }
    );
  }
);

type CategorizationChunkWorkerDeps = {
  runStep: (label: string, fn: () => Promise<unknown>) => Promise<unknown>;
  sleepStep: (label: string, duration: string) => Promise<void>;
  sendChunkEvent: (payload: CategorizeChunkPayload) => Promise<unknown>;
  categorizeChunk: (params: {
    userId: string;
    unifiedTransactionIds?: string[];
    transactionIds?: string[];
  }) => Promise<CategorizeChunkResult>;
  finalizeSuccess: (params: {
    userId: string;
    jobId?: string;
    syncRunId?: string;
  }) => Promise<boolean>;
  finalizeError: (params: {
    userId: string;
    jobId?: string;
    syncRunId?: string;
    reason: CategorizationFailureReason;
    remainingCount: number;
  }) => Promise<boolean>;
  countRemaining: (userId: string) => Promise<number>;
};

const CHUNK_WORKER_RECOVERY_CONTRACT_VERSION = "v1";

export const CHUNK_WORKER_RECOVERY_STEP_IDS = {
  countRemaining: `chunk-worker-recovery/count-remaining/${CHUNK_WORKER_RECOVERY_CONTRACT_VERSION}`,
  finalizeError: `chunk-worker-recovery/finalize-error/${CHUNK_WORKER_RECOVERY_CONTRACT_VERSION}`,
} as const;

type ChunkWorkerRecoveryCountSource = "counted" | "fallback";
type ChunkWorkerRecoveryFinalizeStatus = "succeeded" | "failed";

type ChunkWorkerRecoveryOutcome = {
  remainingCount: number;
  remainingCountSource: ChunkWorkerRecoveryCountSource;
  finalizeStatus: ChunkWorkerRecoveryFinalizeStatus;
};

async function runChunkWorkerFailureRecovery({
  userId,
  jobId,
  syncRunId,
  capturedError,
  deps,
}: {
  userId: string;
  jobId?: string;
  syncRunId?: string;
  capturedError: Error;
  deps: Pick<
    CategorizationChunkWorkerDeps,
    "runStep" | "countRemaining" | "finalizeError"
  >;
}): Promise<ChunkWorkerRecoveryOutcome> {
  let remainingCount = -1;
  let remainingCountSource: ChunkWorkerRecoveryCountSource = "fallback";

  try {
    const countResultRaw = await deps.runStep(
      CHUNK_WORKER_RECOVERY_STEP_IDS.countRemaining,
      async () => deps.countRemaining(userId)
    );
    if (typeof countResultRaw === "number") {
      remainingCount = countResultRaw;
      remainingCountSource = "counted";
    }
  } catch (countError) {
    console.error(
      "[INNGEST_CHUNK_WORKER_ERROR] Failed to count remaining transactions during error recovery",
      {
        userId,
        jobId: jobId ?? null,
        syncRunId: syncRunId ?? null,
        errorName:
          countError instanceof Error ? countError.name : "UnknownError",
        errorMessage:
          countError instanceof Error
            ? truncateForLogs(countError.message)
            : String(countError),
        recoveryContractVersion: CHUNK_WORKER_RECOVERY_CONTRACT_VERSION,
        recoveryStepId: CHUNK_WORKER_RECOVERY_STEP_IDS.countRemaining,
      }
    );
    Sentry.captureException(countError, {
      level: SENTRY_LEVEL_BY_SEVERITY.warning,
      tags: {
        domain: "categorization",
        stage: "categorization.chunk-worker.count-remaining",
        severity: "warning",
      },
      extra: {
        userId,
        jobId: jobId ?? null,
        syncRunId: syncRunId ?? null,
        originalErrorName: capturedError.name,
        originalErrorMessage: truncateForLogs(capturedError.message) ?? null,
        recoveryContractVersion: CHUNK_WORKER_RECOVERY_CONTRACT_VERSION,
        recoveryStepId: CHUNK_WORKER_RECOVERY_STEP_IDS.countRemaining,
        ...CATEGORIZATION_RUNTIME_CONFIG,
      },
    });
  }

  let finalizeStatus: ChunkWorkerRecoveryFinalizeStatus = "succeeded";
  try {
    await deps.runStep(
      CHUNK_WORKER_RECOVERY_STEP_IDS.finalizeError,
      async () => {
        console.error(
          "[INNGEST_CHUNK_WORKER_ERROR] Finalizing sync job as ERROR after escaped worker failure",
          {
            userId,
            jobId: jobId ?? null,
            syncRunId: syncRunId ?? null,
            remainingCount,
            remainingCountSource,
            errorName: capturedError.name,
            errorMessage: truncateForLogs(capturedError.message),
            recoveryContractVersion: CHUNK_WORKER_RECOVERY_CONTRACT_VERSION,
            recoveryStepId: CHUNK_WORKER_RECOVERY_STEP_IDS.finalizeError,
          }
        );
        await deps.finalizeError({
          userId,
          jobId,
          syncRunId,
          reason: "chunk_worker_failed",
          remainingCount,
        });
      }
    );
  } catch (finalizeError) {
    finalizeStatus = "failed";
    Sentry.captureException(finalizeError, {
      level: SENTRY_LEVEL_BY_SEVERITY.warning,
      tags: {
        domain: "categorization",
        stage: "categorization.chunk-worker.finalize-error",
        severity: "warning",
      },
      extra: {
        userId,
        jobId: jobId ?? null,
        syncRunId: syncRunId ?? null,
        remainingCount,
        remainingCountSource,
        originalErrorName: capturedError.name,
        originalErrorMessage: truncateForLogs(capturedError.message) ?? null,
        recoveryContractVersion: CHUNK_WORKER_RECOVERY_CONTRACT_VERSION,
        recoveryStepId: CHUNK_WORKER_RECOVERY_STEP_IDS.finalizeError,
        ...CATEGORIZATION_RUNTIME_CONFIG,
      },
    });
  }

  return {
    remainingCount,
    remainingCountSource,
    finalizeStatus,
  };
}

export async function executeCategorizationChunkWorker(
  payload: CategorizeChunkPayload,
  deps: CategorizationChunkWorkerDeps
) {
  const {
    userId,
    jobId,
    syncRunId,
    unifiedTransactionIds,
    transactionIds,
    retryCount,
  } = payload;
  let result: CategorizeChunkResult;
  try {
    result = (await deps.runStep("categorize-chunk", () =>
      deps.categorizeChunk({ userId, unifiedTransactionIds, transactionIds })
    )) as CategorizeChunkResult;
  } catch (error) {
    const captured = error instanceof Error ? error : new Error(String(error));
    const recoveryOutcome = await runChunkWorkerFailureRecovery({
      userId,
      jobId,
      syncRunId,
      capturedError: captured,
      deps,
    });
    Sentry.captureException(captured, {
      level: SENTRY_LEVEL_BY_SEVERITY.fatal,
      tags: {
        domain: "categorization",
        stage: "categorization.chunk-worker",
        severity: "fatal",
      },
      extra: {
        userId,
        jobId: jobId ?? null,
        syncRunId: syncRunId ?? null,
        remainingCount: recoveryOutcome.remainingCount,
        remainingCountSource: recoveryOutcome.remainingCountSource,
        finalizeStatus: recoveryOutcome.finalizeStatus,
        recoveryContractVersion: CHUNK_WORKER_RECOVERY_CONTRACT_VERSION,
        recoveryStepIdCountRemaining:
          CHUNK_WORKER_RECOVERY_STEP_IDS.countRemaining,
        recoveryStepIdFinalizeError:
          CHUNK_WORKER_RECOVERY_STEP_IDS.finalizeError,
        ...CATEGORIZATION_RUNTIME_CONFIG,
      },
    });
    throw captured;
  }

  if (result.remainingIds?.length) {
    const retryOutcome = await handleChunkRetries(
      {
        userId,
        jobId,
        syncRunId,
        retryCount,
        remainingIds: result.remainingIds,
        remainingIdKind: result.remainingIdKind,
      },
      {
        sleep: deps.sleepStep,
        enqueueRemaining: payload =>
          deps.runStep("reenqueue-remaining", async () => {
            await deps.sendChunkEvent(payload);
          }),
        finalizeAsError: async ({
          userId,
          jobId,
          syncRunId,
          reason,
          remainingCount,
        }) => {
          await deps.runStep("finalize-sync-error-retries", async () => {
            await deps.finalizeError({
              userId,
              jobId,
              syncRunId,
              reason,
              remainingCount,
            });
          });
        },
      }
    );

    if (retryOutcome !== "no_remaining") {
      return result;
    }
  }

  await deps.runStep("finalize-sync-success-after-chunk", async () => {
    await deps.finalizeSuccess({
      userId,
      jobId,
      syncRunId,
    });
  });

  return result;
}
