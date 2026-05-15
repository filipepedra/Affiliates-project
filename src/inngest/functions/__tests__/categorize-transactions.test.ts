import {
  planFanoutPage,
  categorizeChunkBody,
  executeCategorizationChunkWorker,
  CHUNK_WORKER_RECOVERY_STEP_IDS,
  handleChunkRetries,
  finalizeSyncJobAsCategorizationError,
  finalizeSyncJobIfCategorizationCompleted,
  MAX_CHUNK_RETRIES,
  getFanoutPageCount,
  shouldEnqueueNextFanoutPage,
  MAX_FANOUT_PAGES,
} from "../categorize-transactions";
import { prisma } from "@/lib/prisma";
import type { categorizeTransactionsBatch as categorizeTransactionsBatchType } from "@/lib/transactions/categorization/transaction-categorization-with-cache";

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
  captureMessage: jest.fn(),
  addBreadcrumb: jest.fn(),
}));
const Sentry = jest.requireMock("@sentry/nextjs");

jest.mock("@/lib/prisma", () => ({
  prisma: {
    unifiedTransactions: {
      count: jest.fn(),
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
    syncJob: {
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
  },
}));
jest.mock("@/open-finance/consent-replay", () => ({
  runConsentReplayAfterSyncFinalization: jest.fn(),
}));
const { runConsentReplayAfterSyncFinalization } = jest.requireMock(
  "@/open-finance/consent-replay"
);
jest.mock("@/lib/financial-snapshot/build-snapshot-triggers", () => ({
  enqueueFinancialSnapshotRebuildNonFatal: jest.fn().mockResolvedValue(true),
}));
const { enqueueFinancialSnapshotRebuildNonFatal } = jest.requireMock(
  "@/lib/financial-snapshot/build-snapshot-triggers"
);

beforeEach(() => {
  jest.clearAllMocks();
});

function createReplayMemoizedRunStep() {
  const fulfilledByLabel = new Map<string, unknown>();
  const runStep = jest.fn(async <T>(label: string, fn: () => Promise<T>) => {
    if (fulfilledByLabel.has(label)) {
      return fulfilledByLabel.get(label) as T;
    }
    const result = await fn();
    fulfilledByLabel.set(label, result);
    return result;
  });

  return { runStep };
}

describe("categorize transactions helpers", () => {
  test("planFanoutPage respects the fetch limit and cursor", () => {
    const limit = 200;
    const records = Array.from({ length: limit + 1 }, (_, idx) => ({
      id: `id-${idx + 1}`,
      transactionId: `tx-${idx + 1}`,
    }));

    const plan = planFanoutPage({
      fetched: records,
      limit,
      chunkSize: 6,
    });

    expect(plan.enqueuedCount).toBe(limit);
    expect(plan.hasMore).toBe(true);
    expect(plan.nextCursorId).toBe("id-200");
    expect(plan.transactionIds[limit - 1]).toBe("tx-200");
    expect(plan.unifiedTransactionIds[limit - 1]).toBe("id-200");
    expect(plan.chunks[0][0]).toBe("id-1");
    expect(plan.chunks.length).toBe(34);
  });

  test("fanout pagination caps next page when max pages is reached", () => {
    const currentPage = getFanoutPageCount(MAX_FANOUT_PAGES - 1);

    const shouldEnqueue = shouldEnqueueNextFanoutPage({
      hasMore: true,
      nextCursorId: "cursor-1",
      currentPage,
      maxPages: MAX_FANOUT_PAGES,
    });

    expect(shouldEnqueue).toBe(false);
  });

  test("fanout pagination allows next page below cap", () => {
    const currentPage = getFanoutPageCount(0);

    const shouldEnqueue = shouldEnqueueNextFanoutPage({
      hasMore: true,
      nextCursorId: "cursor-1",
      currentPage,
      maxPages: MAX_FANOUT_PAGES,
    });

    expect(shouldEnqueue).toBe(true);
  });

  test("categorizeChunkBody flags remaining ids when time budget is exceeded", async () => {
    const mockPrisma = {
      unifiedTransactions: {
        findMany: jest.fn().mockResolvedValue([
          { id: "db-1", transactionId: "tx-1" },
          { id: "db-2", transactionId: "tx-2" },
          { id: "db-3", transactionId: "tx-3" },
        ]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };

    const categorizeTransactionsBatch = jest.fn() as jest.MockedFunction<
      typeof categorizeTransactionsBatchType
    >;
    categorizeTransactionsBatch.mockResolvedValue({
      categoryMap: new Map([
        ["tx-1", "food"],
        ["tx-2", "service"],
      ]),
      stats: {
        total: 3,
        processed: 2,
        skipped: 1,
        cacheHits: 0,
        llmCalls: 0,
        duration: 123,
      },
      meta: {
        processedTransactionIds: ["tx-1", "tx-2"],
        timeBudgetExceeded: true,
      },
    });

    const result = await categorizeChunkBody(
      { userId: "user-1", transactionIds: ["tx-1", "tx-2", "tx-3"] },
      {
        prisma: mockPrisma as unknown as typeof prisma,
        categorizeTransactionsBatch,
        timeBudgetMs: 12345,
      }
    );

    expect(result.remainingIds).toEqual(["tx-3"]);
    expect(result.totalInChunk).toBe(3);
    expect(result.categorized).toBe(2);
    expect(mockPrisma.unifiedTransactions.updateMany).toHaveBeenCalledTimes(2);
  });

  test("categorizeChunkBody scopes updates by unified row id when provided", async () => {
    const mockPrisma = {
      unifiedTransactions: {
        findMany: jest.fn().mockResolvedValue([
          { id: "db-1", transactionId: "shared-provider-tx" },
          { id: "db-2", transactionId: "shared-provider-tx" },
        ]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };

    const categorizeTransactionsBatch = jest.fn() as jest.MockedFunction<
      typeof categorizeTransactionsBatchType
    >;
    categorizeTransactionsBatch.mockResolvedValue({
      categoryMap: new Map([
        ["db-1", "Alimentação"],
        ["db-2", "Compras"],
      ]),
      stats: {
        total: 2,
        processed: 2,
        skipped: 0,
        cacheHits: 0,
        llmCalls: 0,
        duration: 123,
      },
      meta: {
        processedTransactionIds: ["db-1", "db-2"],
        timeBudgetExceeded: false,
      },
    });

    const result = await categorizeChunkBody(
      { userId: "user-1", unifiedTransactionIds: ["db-1", "db-2"] },
      {
        prisma: mockPrisma as unknown as typeof prisma,
        categorizeTransactionsBatch,
        timeBudgetMs: 12345,
      }
    );

    expect(mockPrisma.unifiedTransactions.findMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        userId: "user-1",
        id: { in: ["db-1", "db-2"] },
      }),
    });
    expect(categorizeTransactionsBatch).toHaveBeenCalledWith(
      [
        { id: "db-1", transactionId: "db-1" },
        { id: "db-2", transactionId: "db-2" },
      ],
      expect.any(Object)
    );
    expect(mockPrisma.unifiedTransactions.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", id: { in: ["db-1"] } },
      data: { category: "Restaurantes e bares" },
    });
    expect(mockPrisma.unifiedTransactions.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", id: { in: ["db-2"] } },
      data: { category: "Compras" },
    });
    expect(result.remainingIdKind).toBe("unifiedTransactionId");
  });

  test("categorizeChunkBody persists canonical Outros for uncategorized LLM output", async () => {
    const mockPrisma = {
      unifiedTransactions: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: "db-1", transactionId: "tx-1" }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };

    const categorizeTransactionsBatch = jest.fn() as jest.MockedFunction<
      typeof categorizeTransactionsBatchType
    >;
    categorizeTransactionsBatch.mockResolvedValue({
      categoryMap: new Map([["tx-1", "__UNCATEGORIZED__"]]),
      stats: {
        total: 1,
        processed: 1,
        skipped: 0,
        cacheHits: 0,
        llmCalls: 1,
        duration: 123,
      },
      meta: {
        processedTransactionIds: ["tx-1"],
        timeBudgetExceeded: false,
      },
    });

    await categorizeChunkBody(
      { userId: "user-1", transactionIds: ["tx-1"] },
      {
        prisma: mockPrisma as unknown as typeof prisma,
        categorizeTransactionsBatch,
        timeBudgetMs: 12345,
      }
    );

    expect(mockPrisma.unifiedTransactions.updateMany).toHaveBeenCalledWith({
      where: {
        userId: "user-1",
        transactionId: { in: ["tx-1"] },
      },
      data: { category: "Outros" },
    });
  });

  test("categorizeChunkBody returns retryable failures as remainingIds", async () => {
    const mockPrisma = {
      unifiedTransactions: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: "db-1", transactionId: "tx-1" }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };

    const categorizeTransactionsBatch = jest.fn() as jest.MockedFunction<
      typeof categorizeTransactionsBatchType
    >;
    categorizeTransactionsBatch.mockResolvedValue({
      categoryMap: new Map(),
      stats: {
        total: 1,
        processed: 1,
        skipped: 0,
        cacheHits: 0,
        llmCalls: 1,
        duration: 123,
      },
      meta: {
        processedTransactionIds: [],
        timeBudgetExceeded: false,
        failedTransactionIds: ["tx-1"],
      },
    });

    const result = await categorizeChunkBody(
      { userId: "user-1", transactionIds: ["tx-1"] },
      {
        prisma: mockPrisma as unknown as typeof prisma,
        categorizeTransactionsBatch,
        timeBudgetMs: 12345,
      }
    );

    expect(result.remainingIds).toEqual(["tx-1"]);
    expect(result.remainingCount).toBe(1);
    expect(result.totalInChunk).toBe(1);
    expect(result.categorized).toBe(0);
    expect(mockPrisma.unifiedTransactions.updateMany).not.toHaveBeenCalled();
  });

  test("categorizeChunkBody logs retryable LLM failures and keeps flow alive", async () => {
    const mockPrisma = {
      unifiedTransactions: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: "db-1", transactionId: "tx-1" }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };

    const categorizeTransactionsBatch = jest.fn() as jest.MockedFunction<
      typeof categorizeTransactionsBatchType
    >;
    categorizeTransactionsBatch.mockResolvedValue({
      categoryMap: new Map(),
      stats: {
        total: 1,
        processed: 1,
        skipped: 0,
        cacheHits: 0,
        llmCalls: 1,
        duration: 123,
      },
      meta: {
        processedTransactionIds: [],
        timeBudgetExceeded: false,
        failedTransactionIds: ["tx-1"],
        failedTransactionReasons: { "tx-1": "rate_limited" },
        failedReasonCounts: { rate_limited: 1 },
        failedTransactionDetails: {
          "tx-1": {
            reason: "rate_limited",
            llmReason: "unexpected_error",
            errorName: "Error",
            errorMessage: "429 Too Many Requests from provider",
          },
        },
      },
    });

    const warnSpy = jest.spyOn(console, "warn").mockImplementation();

    const result = await categorizeChunkBody(
      { userId: "user-1", transactionIds: ["tx-1"] },
      {
        prisma: mockPrisma as unknown as typeof prisma,
        categorizeTransactionsBatch,
        timeBudgetMs: 12345,
      }
    );

    expect(result.remainingIds).toEqual(["tx-1"]);
    expect(warnSpy).toHaveBeenCalledWith(
      "[INNGEST_CHUNK_RETRYABLE] Preserving partial chunk success and scheduling retries",
      expect.objectContaining({
        userId: "user-1",
        chunkTransactionCount: 1,
        failedTransactionCount: 1,
        dominantReason: "rate_limited",
        reasonBreakdown: expect.objectContaining({
          rate_limited: 1,
        }),
      })
    );
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      "categorization chunk retryable failures",
      expect.objectContaining({
        level: "warning",
        tags: expect.objectContaining({
          velocity_failure_reason: "rate_limited",
          llm_error_reason: "rate_limited",
        }),
      })
    );
    expect(Sentry.captureException).not.toHaveBeenCalledWith(
      expect.objectContaining({
        name: "LLMCategorizationError",
      }),
      expect.anything()
    );
    warnSpy.mockRestore();
  });

  test("categorizeChunkBody logs unexpected failures with stack and INNGEST prefix", async () => {
    const mockPrisma = {
      unifiedTransactions: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: "db-1", transactionId: "tx-1" }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };

    const categorizeTransactionsBatch = jest.fn() as jest.MockedFunction<
      typeof categorizeTransactionsBatchType
    >;
    categorizeTransactionsBatch.mockRejectedValue(new Error("boom"));

    const errorSpy = jest.spyOn(console, "error").mockImplementation();
    const warnSpy = jest.spyOn(console, "warn").mockImplementation();

    await expect(
      categorizeChunkBody(
        { userId: "user-1", transactionIds: ["tx-1"] },
        {
          prisma: mockPrisma as unknown as typeof prisma,
          categorizeTransactionsBatch,
          timeBudgetMs: 12345,
        }
      )
    ).rejects.toThrow("boom");

    expect(errorSpy).toHaveBeenCalledWith(
      "[INNGEST_CHUNK_ERROR] Unexpected failure while processing chunk",
      expect.objectContaining({
        userId: "user-1",
        transactionCount: 1,
        errorName: "Error",
        errorMessage: "boom",
        errorStack: expect.any(String),
      })
    );
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Error",
      }),
      expect.objectContaining({
        tags: expect.objectContaining({
          velocity_failure_reason: "none",
        }),
      })
    );
    expect(warnSpy).not.toHaveBeenCalled();

    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  test("categorizeChunkBody keeps quota_exceeded reason for retryable LLM failures", async () => {
    const mockPrisma = {
      unifiedTransactions: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: "db-1", transactionId: "tx-1" }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };

    const categorizeTransactionsBatch = jest.fn() as jest.MockedFunction<
      typeof categorizeTransactionsBatchType
    >;
    categorizeTransactionsBatch.mockResolvedValue({
      categoryMap: new Map(),
      stats: {
        total: 1,
        processed: 1,
        skipped: 0,
        cacheHits: 0,
        llmCalls: 1,
        duration: 123,
      },
      meta: {
        processedTransactionIds: [],
        timeBudgetExceeded: false,
        failedTransactionIds: ["tx-1"],
        failedReasonCounts: { quota_exceeded: 1 },
      },
    });

    await categorizeChunkBody(
      { userId: "user-1", transactionIds: ["tx-1"] },
      {
        prisma: mockPrisma as unknown as typeof prisma,
        categorizeTransactionsBatch,
        timeBudgetMs: 12345,
      }
    );
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      "categorization chunk retryable failures",
      expect.objectContaining({
        tags: expect.objectContaining({
          llm_error_reason: "quota_exceeded",
          velocity_failure_reason: "quota_exceeded",
        }),
      })
    );
  });

  test("categorizeChunkBody uses dominant reason when multiple retryable reasons exist", async () => {
    const mockPrisma = {
      unifiedTransactions: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: "db-1", transactionId: "tx-1" }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };

    const categorizeTransactionsBatch = jest.fn() as jest.MockedFunction<
      typeof categorizeTransactionsBatchType
    >;
    categorizeTransactionsBatch.mockResolvedValue({
      categoryMap: new Map(),
      stats: {
        total: 1,
        processed: 1,
        skipped: 0,
        cacheHits: 0,
        llmCalls: 1,
        duration: 123,
      },
      meta: {
        processedTransactionIds: [],
        timeBudgetExceeded: false,
        failedTransactionIds: ["tx-1"],
        failedReasonCounts: { quota_exceeded: 1, rate_limited: 2 },
      },
    });

    await categorizeChunkBody(
      { userId: "user-1", transactionIds: ["tx-1"] },
      {
        prisma: mockPrisma as unknown as typeof prisma,
        categorizeTransactionsBatch,
        timeBudgetMs: 12345,
      }
    );
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      "categorization chunk retryable failures",
      expect.objectContaining({
        tags: expect.objectContaining({
          llm_error_reason: "rate_limited",
        }),
      })
    );
  });

  test("categorizeChunkBody aggregates normalized reason counts before choosing dominant reason", async () => {
    const mockPrisma = {
      unifiedTransactions: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: "db-1", transactionId: "tx-1" }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };

    const categorizeTransactionsBatch = jest.fn() as jest.MockedFunction<
      typeof categorizeTransactionsBatchType
    >;
    categorizeTransactionsBatch.mockResolvedValue({
      categoryMap: new Map(),
      stats: {
        total: 1,
        processed: 1,
        skipped: 0,
        cacheHits: 0,
        llmCalls: 1,
        duration: 123,
      },
      meta: {
        processedTransactionIds: [],
        timeBudgetExceeded: false,
        failedTransactionIds: ["tx-1"],
        failedReasonCounts: {
          unknown_reason_a: 3,
          unknown_reason_b: 3,
          rate_limited: 4,
        } as Record<string, number>,
      },
    });

    await categorizeChunkBody(
      { userId: "user-1", transactionIds: ["tx-1"] },
      {
        prisma: mockPrisma as unknown as typeof prisma,
        categorizeTransactionsBatch,
        timeBudgetMs: 12345,
      }
    );
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      "categorization chunk retryable failures",
      expect.objectContaining({
        extra: expect.objectContaining({
          reasonBreakdown: expect.objectContaining({
            llm_retryable_error: 6,
            rate_limited: 4,
          }),
        }),
      })
    );
  });

  test("categorizeChunkBody merges retryable failures and time-budget leftovers in remainingIds", async () => {
    const mockPrisma = {
      unifiedTransactions: {
        findMany: jest.fn().mockResolvedValue([
          { id: "db-1", transactionId: "tx-1" },
          { id: "db-2", transactionId: "tx-2" },
          { id: "db-3", transactionId: "tx-3" },
        ]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };

    const categorizeTransactionsBatch = jest.fn() as jest.MockedFunction<
      typeof categorizeTransactionsBatchType
    >;
    categorizeTransactionsBatch.mockResolvedValue({
      categoryMap: new Map([["tx-1", "food"]]),
      stats: {
        total: 3,
        processed: 2,
        skipped: 0,
        cacheHits: 0,
        llmCalls: 2,
        duration: 123,
      },
      meta: {
        processedTransactionIds: ["tx-1", "tx-3"],
        timeBudgetExceeded: true,
        failedTransactionIds: ["tx-3"],
      },
    });

    const result = await categorizeChunkBody(
      { userId: "user-1", transactionIds: ["tx-1", "tx-2", "tx-3"] },
      {
        prisma: mockPrisma as unknown as typeof prisma,
        categorizeTransactionsBatch,
        timeBudgetMs: 12345,
      }
    );

    expect(result.categorized).toBe(1);
    expect(result.remainingIds).toEqual(
      expect.arrayContaining(["tx-2", "tx-3"])
    );
    expect(result.remainingIds).toHaveLength(2);
    expect(result.remainingCount).toBe(2);
  });

  test("executeCategorizationChunkWorker finalizes success on happy path with no remaining IDs", async () => {
    const runStep = jest.fn(async (_label, fn) => fn());
    const sleepStep = jest.fn();
    const sendChunkEvent = jest.fn();
    const categorizeChunk = jest.fn().mockResolvedValue({
      categorized: 1,
      hasMore: false,
      remainingCount: 0,
      totalInChunk: 1,
      remainingIds: [],
    });
    const finalizeSuccess = jest.fn().mockResolvedValue(true);
    const finalizeError = jest.fn().mockResolvedValue(false);
    const countRemaining = jest.fn().mockResolvedValue(0);

    const result = await executeCategorizationChunkWorker(
      {
        userId: "user-1",
        jobId: "job-1",
        syncRunId: "run-1",
        transactionIds: ["tx-1"],
      },
      {
        runStep,
        sleepStep,
        sendChunkEvent,
        categorizeChunk,
        finalizeSuccess,
        finalizeError,
        countRemaining,
      }
    );

    expect(result).toEqual(
      expect.objectContaining({
        categorized: 1,
        remainingCount: 0,
      })
    );
    expect(finalizeSuccess).toHaveBeenCalledWith({
      userId: "user-1",
      jobId: "job-1",
      syncRunId: "run-1",
    });
    expect(finalizeError).not.toHaveBeenCalled();
    expect(countRemaining).not.toHaveBeenCalled();
  });

  test("executeCategorizationChunkWorker finalizes sync job as error when chunk throws", async () => {
    const runStep = jest.fn(async (_label, fn) => fn());
    const sleepStep = jest.fn();
    const sendChunkEvent = jest.fn();
    const categorizeChunk = jest.fn().mockRejectedValue(new Error("boom"));
    const finalizeSuccess = jest.fn().mockResolvedValue(false);
    const finalizeError = jest.fn().mockResolvedValue(true);
    const countRemaining = jest.fn().mockResolvedValue(7);

    await expect(
      executeCategorizationChunkWorker(
        {
          userId: "user-1",
          jobId: "job-1",
          syncRunId: "run-1",
          transactionIds: ["tx-1"],
        },
        {
          runStep,
          sleepStep,
          sendChunkEvent,
          categorizeChunk,
          finalizeSuccess,
          finalizeError,
          countRemaining,
        }
      )
    ).rejects.toThrow("boom");

    expect(finalizeError).toHaveBeenCalledWith({
      userId: "user-1",
      jobId: "job-1",
      syncRunId: "run-1",
      reason: "chunk_worker_failed",
      remainingCount: 7,
    });
    expect(runStep).toHaveBeenCalledWith(
      CHUNK_WORKER_RECOVERY_STEP_IDS.countRemaining,
      expect.any(Function)
    );
    expect(runStep).toHaveBeenCalledWith(
      CHUNK_WORKER_RECOVERY_STEP_IDS.finalizeError,
      expect.any(Function)
    );
    expect(finalizeSuccess).not.toHaveBeenCalled();
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Error",
      }),
      expect.objectContaining({
        tags: expect.objectContaining({
          stage: "categorization.chunk-worker",
        }),
        extra: expect.objectContaining({
          remainingCount: 7,
          jobId: "job-1",
          syncRunId: "run-1",
        }),
      })
    );
  });

  test("executeCategorizationChunkWorker preserves original error when countRemaining fails", async () => {
    const runStep = jest.fn(async (_label, fn) => fn());
    const sleepStep = jest.fn();
    const sendChunkEvent = jest.fn();
    const categorizeChunk = jest.fn().mockRejectedValue(new Error("boom"));
    const finalizeSuccess = jest.fn().mockResolvedValue(false);
    const finalizeError = jest.fn().mockResolvedValue(true);
    const countRemaining = jest
      .fn()
      .mockRejectedValue(new Error("count failed"));

    await expect(
      executeCategorizationChunkWorker(
        {
          userId: "user-1",
          jobId: "job-1",
          syncRunId: "run-1",
          transactionIds: ["tx-1"],
        },
        {
          runStep,
          sleepStep,
          sendChunkEvent,
          categorizeChunk,
          finalizeSuccess,
          finalizeError,
          countRemaining,
        }
      )
    ).rejects.toThrow("boom");

    expect(finalizeError).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: "chunk_worker_failed",
        remainingCount: -1,
      })
    );
    expect(runStep).toHaveBeenCalledWith(
      CHUNK_WORKER_RECOVERY_STEP_IDS.countRemaining,
      expect.any(Function)
    );
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: "count failed" }),
      expect.objectContaining({
        tags: expect.objectContaining({
          stage: "categorization.chunk-worker.count-remaining",
        }),
      })
    );
  });

  test("executeCategorizationChunkWorker rethrows original error when finalizeError fails", async () => {
    const runStep = jest.fn(async (_label, fn) => fn());
    const sleepStep = jest.fn();
    const sendChunkEvent = jest.fn();
    const categorizeChunk = jest.fn().mockRejectedValue(new Error("boom"));
    const finalizeSuccess = jest.fn().mockResolvedValue(false);
    const finalizeError = jest
      .fn()
      .mockRejectedValue(new Error("finalize failed"));
    const countRemaining = jest.fn().mockResolvedValue(2);

    await expect(
      executeCategorizationChunkWorker(
        {
          userId: "user-1",
          jobId: "job-1",
          syncRunId: "run-1",
          transactionIds: ["tx-1"],
        },
        {
          runStep,
          sleepStep,
          sendChunkEvent,
          categorizeChunk,
          finalizeSuccess,
          finalizeError,
          countRemaining,
        }
      )
    ).rejects.toThrow("boom");

    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: "finalize failed" }),
      expect.objectContaining({
        tags: expect.objectContaining({
          stage: "categorization.chunk-worker.finalize-error",
        }),
      })
    );
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: "boom" }),
      expect.objectContaining({
        tags: expect.objectContaining({
          stage: "categorization.chunk-worker",
        }),
        extra: expect.objectContaining({
          finalizeStatus: "failed",
          remainingCount: 2,
        }),
      })
    );
  });

  test("executeCategorizationChunkWorker keeps fallback source when count step resolves with non-number", async () => {
    const runStep = jest.fn(async (label, fn) => {
      if (label === CHUNK_WORKER_RECOVERY_STEP_IDS.countRemaining) {
        return undefined;
      }
      return fn();
    });
    const sleepStep = jest.fn();
    const sendChunkEvent = jest.fn();
    const categorizeChunk = jest.fn().mockRejectedValue(new Error("boom"));
    const finalizeSuccess = jest.fn().mockResolvedValue(false);
    const finalizeError = jest.fn().mockResolvedValue(true);
    const countRemaining = jest.fn();

    await expect(
      executeCategorizationChunkWorker(
        {
          userId: "user-1",
          jobId: "job-1",
          syncRunId: "run-1",
          transactionIds: ["tx-1"],
        },
        {
          runStep,
          sleepStep,
          sendChunkEvent,
          categorizeChunk,
          finalizeSuccess,
          finalizeError,
          countRemaining,
        }
      )
    ).rejects.toThrow("boom");

    expect(countRemaining).not.toHaveBeenCalled();
    expect(finalizeError).toHaveBeenCalledWith(
      expect.objectContaining({
        remainingCount: -1,
      })
    );
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: "boom" }),
      expect.objectContaining({
        tags: expect.objectContaining({
          stage: "categorization.chunk-worker",
        }),
        extra: expect.objectContaining({
          remainingCount: -1,
          remainingCountSource: "fallback",
        }),
      })
    );
  });

  test("executeCategorizationChunkWorker keeps recovery side effects replay-safe with memoized steps", async () => {
    const { runStep } = createReplayMemoizedRunStep();
    const sleepStep = jest.fn();
    const sendChunkEvent = jest.fn();
    const categorizeChunk = jest.fn().mockRejectedValue(new Error("boom"));
    const finalizeSuccess = jest.fn().mockResolvedValue(false);
    const finalizeError = jest.fn().mockResolvedValue(true);
    const countRemaining = jest.fn().mockResolvedValue(5);

    const payload = {
      userId: "user-1",
      jobId: "job-1",
      syncRunId: "run-1",
      transactionIds: ["tx-1"],
    };

    await expect(
      executeCategorizationChunkWorker(payload, {
        runStep,
        sleepStep,
        sendChunkEvent,
        categorizeChunk,
        finalizeSuccess,
        finalizeError,
        countRemaining,
      })
    ).rejects.toThrow("boom");

    await expect(
      executeCategorizationChunkWorker(payload, {
        runStep,
        sleepStep,
        sendChunkEvent,
        categorizeChunk,
        finalizeSuccess,
        finalizeError,
        countRemaining,
      })
    ).rejects.toThrow("boom");

    expect(categorizeChunk).toHaveBeenCalledTimes(2);
    expect(countRemaining).toHaveBeenCalledTimes(1);
    expect(finalizeError).toHaveBeenCalledTimes(1);
    expect(runStep).toHaveBeenCalledWith(
      CHUNK_WORKER_RECOVERY_STEP_IDS.countRemaining,
      expect.any(Function)
    );
    expect(runStep).toHaveBeenCalledWith(
      CHUNK_WORKER_RECOVERY_STEP_IDS.finalizeError,
      expect.any(Function)
    );
  });

  test("handleChunkRetries enqueues another chunk when retries remain", async () => {
    const sleep = jest.fn().mockResolvedValue(undefined);
    const enqueueRemaining = jest.fn().mockResolvedValue(undefined);
    const finalizeAsError = jest.fn().mockResolvedValue(undefined);

    const outcome = await handleChunkRetries(
      { userId: "user-1", remainingIds: ["tx-a", "tx-b"] },
      { sleep, enqueueRemaining, finalizeAsError }
    );

    expect(outcome).toBe("reenqueued");
    expect(sleep).toHaveBeenCalledWith("reenqueue-backoff-1", "5s");
    expect(enqueueRemaining).toHaveBeenCalledWith({
      userId: "user-1",
      transactionIds: ["tx-a", "tx-b"],
      retryCount: 1,
    });
    expect(finalizeAsError).not.toHaveBeenCalled();
  });

  test("handleChunkRetries stops enqueuing when retry budget is exhausted", async () => {
    const sleep = jest.fn();
    const enqueueRemaining = jest.fn();
    const errorSpy = jest.spyOn(console, "error").mockImplementation();
    const finalizeAsError = jest.fn().mockResolvedValue(undefined);

    const outcome = await handleChunkRetries(
      {
        userId: "user-1",
        remainingIds: ["tx-a"],
        retryCount: MAX_CHUNK_RETRIES,
      },
      { sleep, enqueueRemaining, finalizeAsError }
    );

    expect(outcome).toBe("finalized_error");
    expect(sleep).not.toHaveBeenCalled();
    expect(enqueueRemaining).not.toHaveBeenCalled();
    expect(finalizeAsError).toHaveBeenCalledWith({
      userId: "user-1",
      reason: "retries_exhausted",
      remainingCount: 1,
    });
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      "categorization chunk retries exhausted",
      expect.objectContaining({
        level: "warning",
        fingerprint: ["categorization", "retry-exhausted"],
        tags: expect.objectContaining({
          domain: "categorization",
          stage: "retry-exhausted",
          severity: "warning",
          velocity_failure_reason: "retries_exhausted",
        }),
        extra: expect.objectContaining({
          userId: "user-1",
          retryCount: MAX_CHUNK_RETRIES,
          remainingCount: 1,
        }),
      })
    );
    expect(errorSpy).toHaveBeenCalledWith(
      "[INNGEST_CHUNK_RETRY_EXHAUSTED] Skipping remaining transactions after retries",
      expect.objectContaining({
        userId: "user-1",
        remainingCount: 1,
        retryCount: MAX_CHUNK_RETRIES,
        maxRetries: MAX_CHUNK_RETRIES,
      })
    );
    errorSpy.mockRestore();
  });

  test("finalizeSyncJobIfCategorizationCompleted marks sync job as SUCCESS", async () => {
    (prisma.unifiedTransactions.count as jest.Mock).mockResolvedValue(0);
    (prisma.syncJob.findUnique as jest.Mock).mockResolvedValue({
      id: "job-1",
      status: "RUNNING",
      step: "categorization-enqueued",
      meta: { syncRunId: "run-1" },
      updatedAt: new Date("2026-01-01T10:00:00.000Z"),
    });
    (prisma.syncJob.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    runConsentReplayAfterSyncFinalization.mockResolvedValue(undefined);

    const finalized = await finalizeSyncJobIfCategorizationCompleted({
      userId: "user-1",
      jobId: "job-1",
      syncRunId: "run-1",
    });

    expect(finalized).toBe(true);
    expect(prisma.syncJob.findUnique).toHaveBeenCalledWith({
      where: { id: "job-1" },
      select: expect.any(Object),
    });
    expect(prisma.syncJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { in: ["RUNNING", "PENDING"] },
          step: "categorization-enqueued",
        }),
        data: expect.objectContaining({
          status: "SUCCESS",
          progressPct: 100,
          message: "Sync completed",
        }),
      })
    );
    expect(enqueueFinancialSnapshotRebuildNonFatal).toHaveBeenCalledWith(
      {
        userId: "user-1",
        reason: "sync_completed",
      },
      {
        stage: "categorization.finalize-success.snapshot-rebuild",
        jobId: "job-1",
        syncRunId: "run-1",
      }
    );
  });

  test("finalizeSyncJobIfCategorizationCompleted returns true even when snapshot enqueue throws", async () => {
    (prisma.unifiedTransactions.count as jest.Mock).mockResolvedValue(0);
    (prisma.syncJob.findUnique as jest.Mock).mockResolvedValue({
      id: "job-1",
      status: "RUNNING",
      step: "categorization-enqueued",
      meta: { syncRunId: "run-1" },
      updatedAt: new Date("2026-01-01T10:00:00.000Z"),
    });
    (prisma.syncJob.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    runConsentReplayAfterSyncFinalization.mockResolvedValue(undefined);
    enqueueFinancialSnapshotRebuildNonFatal.mockRejectedValue(
      new Error("inngest down")
    );

    const finalized = await finalizeSyncJobIfCategorizationCompleted({
      userId: "user-1",
      jobId: "job-1",
      syncRunId: "run-1",
    });

    expect(finalized).toBe(true);
  });

  test("finalizeSyncJobAsCategorizationError does not enqueue snapshot rebuild", async () => {
    (prisma.syncJob.findUnique as jest.Mock).mockResolvedValue({
      id: "job-err",
      status: "RUNNING",
      step: "categorization-enqueued",
      meta: { syncRunId: "run-err" },
      updatedAt: new Date("2026-01-01T10:00:00.000Z"),
    });
    (prisma.syncJob.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    runConsentReplayAfterSyncFinalization.mockResolvedValue(undefined);

    await finalizeSyncJobAsCategorizationError({
      userId: "user-1",
      jobId: "job-err",
      syncRunId: "run-err",
      reason: "retries_exhausted",
      remainingCount: 0,
    });

    expect(enqueueFinancialSnapshotRebuildNonFatal).not.toHaveBeenCalled();
  });

  test("finalizeSyncJobIfCategorizationCompleted marks sync job as ERROR for authorised consent with zero resources", async () => {
    (prisma.unifiedTransactions.count as jest.Mock).mockResolvedValue(0);
    (prisma.syncJob.findUnique as jest.Mock).mockResolvedValue({
      id: "job-zero-resources",
      status: "RUNNING",
      step: "categorization-enqueued",
      meta: {
        syncRunId: "run-zero-resources",
        degradedAuthorisedZeroResourcesDetected: true,
      },
      updatedAt: new Date("2026-01-01T10:00:00.000Z"),
    });
    (prisma.syncJob.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    runConsentReplayAfterSyncFinalization.mockResolvedValue(undefined);

    const finalized = await finalizeSyncJobIfCategorizationCompleted({
      userId: "user-zero-resources",
      jobId: "job-zero-resources",
      syncRunId: "run-zero-resources",
    });

    expect(finalized).toBe(true);
    expect(prisma.syncJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { in: ["RUNNING", "PENDING", "SUCCESS"] },
          step: "categorization-enqueued",
        }),
        data: expect.objectContaining({
          status: "ERROR",
          progressPct: 100,
          message:
            "Não encontramos contas ou cartões disponíveis nos consentimentos autorizados. Reconecte sua instituição e tente sincronizar novamente.",
          error:
            "Não encontramos contas ou cartões disponíveis nos consentimentos autorizados. Reconecte sua instituição e tente sincronizar novamente.",
          meta: expect.objectContaining({
            syncFailureReason: "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES",
          }),
        }),
      })
    );
    expect(runConsentReplayAfterSyncFinalization).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: "job-zero-resources",
        userId: "user-zero-resources",
      })
    );
  });

  test("finalizeSyncJobIfCategorizationCompleted marks sync job as ERROR when only syncFailureReason is present", async () => {
    (prisma.unifiedTransactions.count as jest.Mock).mockResolvedValue(0);
    (prisma.syncJob.findUnique as jest.Mock).mockResolvedValue({
      id: "job-zero-resources-reason-only",
      status: "RUNNING",
      step: "categorization-enqueued",
      meta: {
        syncRunId: "run-zero-resources-reason-only",
        syncFailureReason: "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES",
      },
      updatedAt: new Date("2026-01-01T10:00:00.000Z"),
    });
    (prisma.syncJob.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    runConsentReplayAfterSyncFinalization.mockResolvedValue(undefined);

    const finalized = await finalizeSyncJobIfCategorizationCompleted({
      userId: "user-zero-resources-reason-only",
      jobId: "job-zero-resources-reason-only",
      syncRunId: "run-zero-resources-reason-only",
    });

    expect(finalized).toBe(true);
    expect(prisma.syncJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { in: ["RUNNING", "PENDING", "SUCCESS"] },
        }),
        data: expect.objectContaining({
          status: "ERROR",
          message:
            "Não encontramos contas ou cartões disponíveis nos consentimentos autorizados. Reconecte sua instituição e tente sincronizar novamente.",
          meta: expect.objectContaining({
            syncFailureReason: "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES",
          }),
        }),
      })
    );
  });

  test("finalizeSyncJobIfCategorizationCompleted overrides SUCCESS to ERROR for degraded zero-resources marker", async () => {
    (prisma.unifiedTransactions.count as jest.Mock).mockResolvedValue(0);
    (prisma.syncJob.findUnique as jest.Mock).mockResolvedValue({
      id: "job-success-but-degraded",
      status: "SUCCESS",
      step: "categorization-enqueued",
      meta: {
        syncRunId: "run-success-but-degraded",
        syncFailureReason: "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES",
      },
      updatedAt: new Date("2026-01-01T10:00:00.000Z"),
    });
    (prisma.syncJob.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    runConsentReplayAfterSyncFinalization.mockResolvedValue(undefined);

    const finalized = await finalizeSyncJobIfCategorizationCompleted({
      userId: "user-success-but-degraded",
      jobId: "job-success-but-degraded",
      syncRunId: "run-success-but-degraded",
    });

    expect(finalized).toBe(true);
    expect(prisma.syncJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { in: ["RUNNING", "PENDING", "SUCCESS"] },
        }),
        data: expect.objectContaining({
          status: "ERROR",
          message:
            "Não encontramos contas ou cartões disponíveis nos consentimentos autorizados. Reconecte sua instituição e tente sincronizar novamente.",
          meta: expect.objectContaining({
            syncFailureReason: "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES",
          }),
        }),
      })
    );
  });

  test("finalizeSyncJobAsCategorizationError marks sync job as ERROR", async () => {
    (prisma.syncJob.findUnique as jest.Mock).mockResolvedValue({
      id: "job-2",
      status: "RUNNING",
      step: "categorization-enqueued",
      meta: { categorizationTotal: 4, syncRunId: "run-2" },
      updatedAt: new Date("2026-01-01T10:00:00.000Z"),
    });
    (prisma.syncJob.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    runConsentReplayAfterSyncFinalization.mockResolvedValue(undefined);

    const finalized = await finalizeSyncJobAsCategorizationError({
      userId: "user-2",
      jobId: "job-2",
      syncRunId: "run-2",
      reason: "fanout_pagination_cap_reached",
      remainingCount: 4,
    });

    expect(finalized).toBe(true);
    expect(prisma.syncJob.findUnique).toHaveBeenCalledWith({
      where: { id: "job-2" },
      select: expect.any(Object),
    });
    expect(prisma.syncJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { in: ["RUNNING", "PENDING", "SUCCESS"] },
          step: "categorization-enqueued",
        }),
        data: expect.objectContaining({
          status: "ERROR",
          progressPct: 100,
          message:
            "A categorização das transações falhou. Tente sincronizar novamente.",
          meta: expect.objectContaining({
            categorizationFailureReason: "fanout_pagination_cap_reached",
            categorizationRemainingAfterRetries: 4,
          }),
        }),
      })
    );
  });

  test("finalizeSyncJobIfCategorizationCompleted enqueues replay when replay flag is present", async () => {
    (prisma.unifiedTransactions.count as jest.Mock).mockResolvedValue(0);
    (prisma.syncJob.findUnique as jest.Mock).mockResolvedValue({
      id: "job-replay-success",
      status: "RUNNING",
      step: "categorization-enqueued",
      meta: { syncRunId: "run-replay", consentReplayRequested: true },
      updatedAt: new Date("2026-01-01T10:00:00.000Z"),
    });
    (prisma.syncJob.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    runConsentReplayAfterSyncFinalization.mockResolvedValue(undefined);

    const finalized = await finalizeSyncJobIfCategorizationCompleted({
      userId: "user-replay",
      jobId: "job-replay-success",
      syncRunId: "run-replay",
    });

    expect(finalized).toBe(true);
    expect(runConsentReplayAfterSyncFinalization).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: "job-replay-success",
        userId: "user-replay",
      })
    );
  });

  test("finalizeSyncJobAsCategorizationError enqueues replay when replay flag is present", async () => {
    (prisma.syncJob.findUnique as jest.Mock).mockResolvedValue({
      id: "job-replay-error",
      status: "RUNNING",
      step: "categorization-enqueued",
      meta: { syncRunId: "run-replay-error", consentReplayRequested: true },
      updatedAt: new Date("2026-01-01T10:00:00.000Z"),
    });
    (prisma.syncJob.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    runConsentReplayAfterSyncFinalization.mockResolvedValue(undefined);

    const finalized = await finalizeSyncJobAsCategorizationError({
      userId: "user-replay-error",
      jobId: "job-replay-error",
      syncRunId: "run-replay-error",
      reason: "retries_exhausted",
      remainingCount: 2,
    });

    expect(finalized).toBe(true);
    expect(runConsentReplayAfterSyncFinalization).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: "job-replay-error",
        userId: "user-replay-error",
      })
    );
  });

  test("finalization ignores stale run IDs", async () => {
    (prisma.unifiedTransactions.count as jest.Mock).mockResolvedValue(0);
    (prisma.syncJob.findUnique as jest.Mock).mockResolvedValue({
      id: "job-3",
      status: "RUNNING",
      step: "categorization-enqueued",
      meta: { syncRunId: "run-current" },
      updatedAt: new Date("2026-01-01T10:00:00.000Z"),
    });

    const finalized = await finalizeSyncJobIfCategorizationCompleted({
      userId: "user-3",
      jobId: "job-3",
      syncRunId: "run-stale",
    });

    expect(finalized).toBe(false);
    expect(prisma.syncJob.updateMany).not.toHaveBeenCalled();
  });

  test("finalization logs warning when identifiers are missing", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    const finalized = await finalizeSyncJobAsCategorizationError({
      userId: "user-4",
      reason: "retries_exhausted",
      remainingCount: 2,
    });

    expect(finalized).toBe(false);
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      "categorization error finalization skipped",
      expect.objectContaining({
        level: "warning",
        extra: expect.objectContaining({
          userId: "user-4",
          jobId: null,
          syncRunId: null,
        }),
      })
    );
    expect(warnSpy).toHaveBeenCalledWith(
      "Skipping sync job ERROR finalization for user user-4: missing jobId or syncRunId."
    );
    warnSpy.mockRestore();
  });
});

describe("categorization runtime env config", () => {
  const originalEnv = process.env;

  async function loadCategorizationModule(
    envOverrides: Record<string, string | undefined>
  ) {
    process.env = { ...originalEnv };
    Object.entries(envOverrides).forEach(([key, value]) => {
      if (value === undefined) {
        delete process.env[key];
        return;
      }
      process.env[key] = value;
    });
    jest.resetModules();

    const createFunction = jest.fn((config, trigger, handler) => ({
      config,
      trigger,
      handler,
    }));
    const send = jest.fn().mockResolvedValue(undefined);
    const categorizeTransactionsBatch = jest.fn().mockResolvedValue({
      categoryMap: new Map([["tx-1", "food"]]),
      stats: {
        total: 1,
        processed: 1,
        skipped: 0,
        cacheHits: 0,
        llmCalls: 1,
        duration: 1,
      },
      meta: {
        processedTransactionIds: ["tx-1"],
        timeBudgetExceeded: false,
      },
    });
    const mockedPrisma = {
      unifiedTransactions: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: "db-1", transactionId: "tx-1" }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      syncJob: {
        findUnique: jest.fn(),
        updateMany: jest.fn(),
      },
    };

    jest.doMock("../../client", () => ({
      inngest: { createFunction, send },
    }));
    jest.doMock("@/lib/prisma", () => ({
      prisma: mockedPrisma,
    }));
    jest.doMock(
      "@/lib/transactions/categorization/transaction-categorization-with-cache",
      () => ({ categorizeTransactionsBatch })
    );

    let moduleUnderTest: typeof import("../categorize-transactions");
    await jest.isolateModulesAsync(async () => {
      moduleUnderTest = await import("../categorize-transactions");
    });

    return {
      moduleUnderTest: moduleUnderTest!,
      createFunction,
      send,
      categorizeTransactionsBatch,
      mockedPrisma,
    };
  }

  afterEach(() => {
    process.env = originalEnv;
    jest.resetModules();
    jest.clearAllMocks();
  });

  test("uses CATEGORIZATION_WORKER_CONCURRENCY_LIMIT for chunk worker concurrency", async () => {
    const { moduleUnderTest } = await loadCategorizationModule({
      CATEGORIZATION_WORKER_CONCURRENCY_LIMIT: "4",
    });

    const worker =
      moduleUnderTest.categorizeUncategorizedTransactions as unknown as {
        config: {
          concurrency: {
            limit: number;
          };
        };
      };

    expect(worker.config.concurrency.limit).toBe(4);
  });

  test("uses hardcoded default of 5 when CATEGORIZATION_WORKER_CONCURRENCY_LIMIT is not set", async () => {
    const { moduleUnderTest } = await loadCategorizationModule({
      CATEGORIZATION_WORKER_CONCURRENCY_LIMIT: undefined,
    });

    const worker =
      moduleUnderTest.categorizeUncategorizedTransactions as unknown as {
        config: {
          concurrency: {
            limit: number;
          };
        };
      };

    expect(worker.config.concurrency.limit).toBe(5);
  });

  test("falls back to default when CATEGORIZATION_WORKER_CONCURRENCY_LIMIT is an invalid value", async () => {
    const { moduleUnderTest } = await loadCategorizationModule({
      CATEGORIZATION_WORKER_CONCURRENCY_LIMIT: "invalid",
    });

    const worker =
      moduleUnderTest.categorizeUncategorizedTransactions as unknown as {
        config: {
          concurrency: {
            limit: number;
          };
        };
      };

    expect(worker.config.concurrency.limit).toBe(5);
  });

  test("applies scenario runtime env values for chunk/time/concurrency config", async () => {
    const { moduleUnderTest, send, categorizeTransactionsBatch, mockedPrisma } =
      await loadCategorizationModule({
        CATEGORIZATION_CHUNK_SIZE: "10",
        CATEGORIZATION_TIME_BUDGET_MS: "540000",
        CATEGORIZATION_CONCURRENT_LIMIT: "4",
        CATEGORIZATION_WORKER_CONCURRENCY_LIMIT: "5",
      });

    mockedPrisma.unifiedTransactions.findMany.mockImplementation(
      async (query: { where?: { transactionId?: { in?: string[] } } }) => {
        if (query.where?.transactionId?.in) {
          return [{ id: "db-1", transactionId: "tx-1" }];
        }
        return [
          { id: "db-1", transactionId: "tx-1" },
          { id: "db-2", transactionId: "tx-2" },
          { id: "db-3", transactionId: "tx-3" },
          { id: "db-4", transactionId: "tx-4" },
          { id: "db-5", transactionId: "tx-5" },
          { id: "db-6", transactionId: "tx-6" },
          { id: "db-7", transactionId: "tx-7" },
          { id: "db-8", transactionId: "tx-8" },
          { id: "db-9", transactionId: "tx-9" },
          { id: "db-10", transactionId: "tx-10" },
          { id: "db-11", transactionId: "tx-11" },
        ];
      }
    );

    const worker =
      moduleUnderTest.categorizeUncategorizedTransactions as unknown as {
        config: { concurrency: { limit: number } };
        handler: (arg: {
          event: { data: { userId: string; transactionIds: string[] } };
          step: {
            run: <T>(name: string, fn: () => Promise<T>) => Promise<T>;
            sleep: (name: string, duration: string) => Promise<void>;
          };
        }) => Promise<unknown>;
      };
    const fanout =
      moduleUnderTest.categorizeUncategorizedTransactionsFanout as unknown as {
        handler: (arg: {
          event: { data: { userId: string } };
          step: {
            run: <T>(name: string, fn: () => Promise<T>) => Promise<T>;
          };
        }) => Promise<unknown>;
      };

    const step = {
      run: async <T>(_name: string, fn: () => Promise<T>) => fn(),
      sleep: async () => undefined,
    };

    await worker.handler({
      event: {
        data: {
          userId: "user-1",
          transactionIds: ["tx-1"],
        },
      },
      step,
    });

    await fanout.handler({
      event: {
        data: { userId: "user-1" },
      },
      step: {
        run: async <T>(_name: string, fn: () => Promise<T>) => fn(),
      },
    });

    expect(worker.config.concurrency.limit).toBe(5);
    expect(categorizeTransactionsBatch).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({
        timeBudgetMs: 540000,
        concurrentLimit: 4,
      })
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith([
      expect.objectContaining({
        name: "transaction/categorize.chunk",
        data: expect.objectContaining({
          userId: "user-1",
          unifiedTransactionIds: [
            "db-1",
            "db-2",
            "db-3",
            "db-4",
            "db-5",
            "db-6",
            "db-7",
            "db-8",
            "db-9",
            "db-10",
          ],
        }),
      }),
      expect.objectContaining({
        name: "transaction/categorize.chunk",
        data: expect.objectContaining({
          userId: "user-1",
          unifiedTransactionIds: ["db-11"],
        }),
      }),
    ]);
  });

  test("caps worker concurrency to a safe maximum when env value is too high", async () => {
    const { moduleUnderTest } = await loadCategorizationModule({
      CATEGORIZATION_WORKER_CONCURRENCY_LIMIT: "1000",
    });

    const worker =
      moduleUnderTest.categorizeUncategorizedTransactions as unknown as {
        config: {
          concurrency: {
            limit: number;
          };
        };
      };

    expect(worker.config.concurrency.limit).toBe(20);
  });

  test("caps llm concurrent limit to a safe maximum when env value is too high", async () => {
    const { moduleUnderTest, categorizeTransactionsBatch, mockedPrisma } =
      await loadCategorizationModule({
        CATEGORIZATION_CONCURRENT_LIMIT: "1000",
      });

    mockedPrisma.unifiedTransactions.findMany.mockResolvedValue([
      { id: "db-1", transactionId: "tx-1" },
    ]);

    const worker =
      moduleUnderTest.categorizeUncategorizedTransactions as unknown as {
        handler: (arg: {
          event: { data: { userId: string; transactionIds: string[] } };
          step: {
            run: <T>(name: string, fn: () => Promise<T>) => Promise<T>;
            sleep: (name: string, duration: string) => Promise<void>;
          };
        }) => Promise<unknown>;
      };

    const step = {
      run: async <T>(_name: string, fn: () => Promise<T>) => fn(),
      sleep: async () => undefined,
    };

    await worker.handler({
      event: {
        data: {
          userId: "user-1",
          transactionIds: ["tx-1"],
        },
      },
      step,
    });

    expect(categorizeTransactionsBatch).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({
        concurrentLimit: 20,
      })
    );
  });
});
