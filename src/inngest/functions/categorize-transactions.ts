import * as Sentry from "@sentry/nextjs";
import { inngest } from "../client";
import { prisma } from "@/lib/prisma";
import { categorizeTransactionsBatch } from "@/lib/transactions/categorization/transaction-categorization-with-cache";

const parsePositiveIntEnv = (
  rawValue: string | undefined,
  fallback: number
): number => {
  const parsed = Number.parseInt(rawValue ?? "", 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
};

const CHUNK_SIZE = parsePositiveIntEnv(
  process.env.CATEGORIZATION_CHUNK_SIZE,
  5
);
const TIME_BUDGET_MS = parsePositiveIntEnv(
  process.env.CATEGORIZATION_TIME_BUDGET_MS,
  200000
);
const CONCURRENT_LIMIT = parsePositiveIntEnv(
  process.env.CATEGORIZATION_CONCURRENT_LIMIT,
  1
);
const FANOUT_LIMIT = 200; // MÃ¡ximo de transaÃ§Ãµes buscadas por fanout
const FANOUT_FETCH_LIMIT = FANOUT_LIMIT + 1;
export const MAX_FANOUT_PAGES = 10; // Limitar profundidade do fanout por execuÃ§Ã£o
export const MAX_CHUNK_RETRIES = 2;

export interface FanoutRecord {
  id: string;
  transactionId: string;
}

export interface FanoutPlan {
  transactionIds: string[];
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
  const chunks: string[][] = [];
  for (let i = 0; i < transactionIds.length; i += chunkSize) {
    chunks.push(transactionIds.slice(i, i + chunkSize));
  }
  const hasMore = fetched.length > limit;
  const nextCursorId = enqueuedBatch.length
    ? enqueuedBatch[enqueuedBatch.length - 1].id
    : undefined;
  return {
    transactionIds,
    chunks,
    hasMore,
    nextCursorId,
    enqueuedCount: transactionIds.length,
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
}

export interface ChunkRetryDeps {
  sleep: (label: string, duration: string) => Promise<void>;
  enqueueRemaining: (payload: CategorizeChunkPayload) => Promise<unknown>;
}

interface CategorizeRequestedPayload {
  userId: string;
  cursorId?: string;
  pageCount?: number;
}

interface CategorizeChunkPayload {
  userId: string;
  transactionIds?: string[];
  retryCount?: number;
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
    const { userId, cursorId, pageCount } =
      event.data as CategorizeRequestedPayload;
    const currentPage = getFanoutPageCount(pageCount);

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
      `ðŸ“¦ Fanout: fetched ${fetchedUncategorized.length} uncategorized transactions for user ${userId}${cursorId ? ` (cursorId=${cursorId})` : ""} and enqueuing ${fanoutPlan.enqueuedCount}`
    );

    if (fanoutPlan.enqueuedCount === 0) {
      console.log(
        `âœ… Todas as transaÃ§Ãµes jÃ¡ foram categorizadas para usuÃ¡rio ${userId}`
      );
      return { enqueued: 0, hasMore: false };
    }

    await step.run("enqueue-chunks", async () => {
      for (const chunk of fanoutPlan.chunks) {
        await inngest.send({
          name: "transaction/categorize.chunk",
          data: { userId, transactionIds: chunk },
        });
      }
      const fanoutMetrics = {
        userId,
        chunks: fanoutPlan.chunks.length,
        transactions: fanoutPlan.transactionIds.length,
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
      `ðŸš€ Fanout: enqueued ${fanoutPlan.chunks.length} chunks (${fanoutPlan.transactionIds.length} transactions) for user ${userId}`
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
            cursorId: fanoutPlan.nextCursorId,
            pageCount: currentPage,
          },
        });
      });
    } else if (fanoutPlan.hasMore && fanoutPlan.nextCursorId) {
      console.warn(
        `Fanout pagination cap reached for user ${userId} (page=${currentPage}, max=${MAX_FANOUT_PAGES}).`
      );
    }

    return {
      enqueued: fanoutPlan.enqueuedCount,
      hasMore: shouldEnqueueNextPage,
    };
  }
);

export async function categorizeChunkBody(
  { userId, transactionIds }: { userId: string; transactionIds?: string[] },
  deps: CategorizeChunkDeps
): Promise<CategorizeChunkResult> {
  if (!transactionIds?.length) {
    console.log(
      `Chunk vazio recebido para usuÃ¡rio ${userId}; nada para categorizar.`
    );
    return {
      categorized: 0,
      hasMore: false,
      remainingCount: 0,
      totalInChunk: 0,
      remainingIds: [],
    };
  }

  // Buscar transaÃ§Ãµes especÃ­ficas do chunk (evita duplicidade entre chunks)
  const uncategorized = await deps.prisma.unifiedTransactions.findMany({
    where: {
      userId,
      transactionId: { in: transactionIds },
      category: null,
      isInvestment: false,
      sameHolder: false,
      isBillPayment: false,
    },
  });

  if (uncategorized.length === 0) {
    console.log(
      `âœ… Nenhuma transaÃ§Ã£o pendente no chunk para usuÃ¡rio ${userId}`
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
    `ðŸ·ï¸ Categorizando ${uncategorized.length} transaÃ§Ãµes (chunk) para usuÃ¡rio ${userId}...`
  );

  // Log IDs das transaÃ§Ãµes sendo processadas para diagnÃ³stico
  const chunkTransactionIds = uncategorized.map(tx => tx.transactionId);
  console.log(
    `ðŸ“‹ IDs das transaÃ§Ãµes neste chunk: ${chunkTransactionIds
      .slice(0, 5)
      .join(
        ", "
      )}${chunkTransactionIds.length > 5 ? `... (+${chunkTransactionIds.length - 5} mais)` : ""}`
  );

  // Categorizar este chunk
  const categorizationResult = await deps.categorizeTransactionsBatch(
    uncategorized,
    {
      verbose: true,
      timeBudgetMs: deps.timeBudgetMs,
      concurrentLimit: CONCURRENT_LIMIT,
    }
  );
  const processedTransactionIds = new Set(
    categorizationResult.meta?.processedTransactionIds ?? []
  );
  const timeBudgetExceeded =
    categorizationResult.meta?.timeBudgetExceeded ?? false;

  // ========== BATCH UPDATES: Agrupar por categoria e atualizar em batch ==========
  const updatesByCategory = new Map<string, string[]>();
  const uncategorizedInChunk: string[] = [];
  const failureReasonCounts = new Map<string, number>();
  const failureReasonSamples = new Map<string, string[]>();

  uncategorized.forEach(tx => {
    const category = categorizationResult.categoryMap.get(tx.transactionId);
    if (category) {
      if (!updatesByCategory.has(category)) {
        updatesByCategory.set(category, []);
      }
      updatesByCategory.get(category)!.push(tx.transactionId);
    } else {
      // Registrar transaÃ§Ãµes que nÃ£o foram categorizadas
      const wasProcessed = processedTransactionIds.has(tx.transactionId);
      const reason =
        !wasProcessed && timeBudgetExceeded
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
        samples.push(tx.transactionId);
        failureReasonSamples.set(reason, samples);
      }
      uncategorizedInChunk.push(tx.transactionId);
    }
  });

  // Processar updates em batch, limitando a simultaneidade para evitar pico de conexÃµes
  const CATEGORY_UPDATE_CONCURRENCY = 3;
  const categories = Array.from(updatesByCategory.entries());
  let updated = 0;

  for (let i = 0; i < categories.length; i += CATEGORY_UPDATE_CONCURRENCY) {
    const batch = categories.slice(i, i + CATEGORY_UPDATE_CONCURRENCY);
    await Promise.all(
      batch.map(([category, transactionIds]) =>
        deps.prisma.unifiedTransactions.updateMany({
          where: {
            userId,
            transactionId: { in: transactionIds },
          },
          data: { category },
        })
      )
    );
    // Atualiza o contador de forma segura apÃ³s o batch ser concluÃ­do
    updated += batch.reduce((acc, [, ids]) => acc + ids.length, 0);
  }

  console.log(`âœ… ${updated} transactions categorized in this chunk`);

  // Log transaÃ§Ãµes que nÃ£o foram categorizadas para diagnÃ³stico
  if (uncategorizedInChunk.length > 0) {
    const reasonSummary = Array.from(failureReasonCounts.entries())
      .map(([reason, count]) => `${reason}=${count}`)
      .join(", ");
    console.log(
      `${uncategorizedInChunk.length} transaÃ§Ãµes nÃ£o foram categorizadas neste chunk (${reasonSummary}): ${uncategorizedInChunk
        .slice(0, 5)
        .join(
          ", "
        )}${uncategorizedInChunk.length > 5 ? `... (+${uncategorizedInChunk.length - 5} mais)` : ""}`
    );
    failureReasonSamples.forEach((samples, reason) => {
      console.log(`   â†³ ${reason} sample: ${samples.join(", ")}`);
    });
  }
  // ==============================================================================

  // Verificar se ainda hÃ¡ mais transaÃ§Ãµes para processar (sem usar count)
  return {
    categorized: updated,
    hasMore: false,
    remainingCount: 0,
    totalInChunk: uncategorized.length,
    remainingIds: uncategorizedInChunk,
  };
}

export async function handleChunkRetries(
  {
    userId,
    remainingIds,
    retryCount,
  }: {
    userId: string;
    remainingIds?: string[];
    retryCount?: number;
  },
  deps: ChunkRetryDeps
) {
  if (!remainingIds?.length) {
    return;
  }

  const effectiveRetryCount = retryCount ?? 0;
  if (effectiveRetryCount < MAX_CHUNK_RETRIES) {
    const nextRetry = effectiveRetryCount + 1;
    const backoffSeconds = Math.min(30, 5 * 2 ** (nextRetry - 1));
    await deps.sleep(`reenqueue-backoff-${nextRetry}`, `${backoffSeconds}s`);
    await deps.enqueueRemaining({
      userId,
      transactionIds: remainingIds,
      retryCount: nextRetry,
    });
    console.log(
      `ðŸ” Reenqueued ${remainingIds.length} remaining transactions for user ${userId} (retry ${nextRetry}/${MAX_CHUNK_RETRIES}, backoff ${backoffSeconds}s)`
    );
  } else {
    console.warn(
      `ðŸ›‘ Skipping ${remainingIds.length} remaining transactions for user ${userId} after ${MAX_CHUNK_RETRIES} retries`
    );
  }
}

export const categorizeUncategorizedTransactions = inngest.createFunction(
  {
    id: "categorize-uncategorized-transactions",
    name: "Categorization Chunk Worker",
    retries: 3,
    concurrency: {
      limit: 4, // Processar atÃ© 4 chunks por usuÃ¡rio simultaneamente
      key: "event.data.userId",
    },
  },
  { event: "transaction/categorize.chunk" },
  async ({ event, step }) => {
    const { userId, transactionIds, retryCount } =
      event.data as CategorizeChunkPayload;

    const result = await step.run("categorize-chunk", () =>
      categorizeChunkBody(
        { userId, transactionIds },
        {
          prisma,
          categorizeTransactionsBatch,
          timeBudgetMs: TIME_BUDGET_MS,
        }
      )
    );

    if (result.remainingIds?.length) {
      await handleChunkRetries(
        { userId, retryCount, remainingIds: result.remainingIds },
        {
          sleep: (label, duration) => step.sleep(label, duration),
          enqueueRemaining: payload =>
            step.run("reenqueue-remaining", async () => {
              await inngest.send({
                name: "transaction/categorize.chunk",
                data: payload,
              });
            }),
        }
      );
    }

    return result;
  }
);
