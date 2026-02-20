import {
  planFanoutPage,
  categorizeChunkBody,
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

beforeEach(() => {
  jest.clearAllMocks();
});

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

  test("categorizeChunkBody throws when retryable LLM errors are reported", async () => {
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

    const chunkPromise = categorizeChunkBody(
      { userId: "user-1", transactionIds: ["tx-1"] },
      {
        prisma: mockPrisma as unknown as typeof prisma,
        categorizeTransactionsBatch,
        timeBudgetMs: 12345,
      }
    );

    await expect(chunkPromise).rejects.toMatchObject({
      name: "LLMCategorizationError",
      reason: "llm_retryable_error",
      retryable: true,
    });
    await expect(chunkPromise).rejects.toThrow(
      "dominantReason=llm_retryable_error"
    );
    expect(mockPrisma.unifiedTransactions.updateMany).not.toHaveBeenCalled();
  });

  test("categorizeChunkBody logs LLM failures with INNGEST prefix and metadata", async () => {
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
    ).rejects.toMatchObject({
      name: "LLMCategorizationError",
      reason: "rate_limited",
      retryable: true,
    });

    expect(errorSpy).toHaveBeenCalledWith(
      "[INNGEST_CHUNK_ERROR] LLM failure while processing chunk",
      expect.objectContaining({
        userId: "user-1",
        transactionCount: 1,
        errorName: "LLMCategorizationError",
        llmErrorReason: "rate_limited",
        llmErrorDetails: expect.objectContaining({
          failedTransactionCount: 1,
          dominantReason: "rate_limited",
        }),
      })
    );
    expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({
        category: "categorization",
        message: "categorizeChunkBody failed",
        level: "error",
        data: expect.objectContaining({
          userId: "user-1",
          transactionCount: 1,
          llmErrorReason: "rate_limited",
        }),
      })
    );
    expect(warnSpy).not.toHaveBeenCalled();

    errorSpy.mockRestore();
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

    await expect(
      categorizeChunkBody(
        { userId: "user-1", transactionIds: ["tx-1"] },
        {
          prisma: mockPrisma as unknown as typeof prisma,
          categorizeTransactionsBatch,
          timeBudgetMs: 12345,
        }
      )
    ).rejects.toMatchObject({
      name: "LLMCategorizationError",
      reason: "quota_exceeded",
      retryable: true,
    });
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

    await expect(
      categorizeChunkBody(
        { userId: "user-1", transactionIds: ["tx-1"] },
        {
          prisma: mockPrisma as unknown as typeof prisma,
          categorizeTransactionsBatch,
          timeBudgetMs: 12345,
        }
      )
    ).rejects.toMatchObject({
      name: "LLMCategorizationError",
      reason: "rate_limited",
      retryable: true,
    });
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

    await expect(
      categorizeChunkBody(
        { userId: "user-1", transactionIds: ["tx-1"] },
        {
          prisma: mockPrisma as unknown as typeof prisma,
          categorizeTransactionsBatch,
          timeBudgetMs: 12345,
        }
      )
    ).rejects.toMatchObject({
      name: "LLMCategorizationError",
      reason: "rate_limited",
      retryable: true,
      details: expect.objectContaining({
        reasonBreakdown: expect.objectContaining({
          llm_retryable_error: 6,
          rate_limited: 4,
        }),
      }),
    });
  });

  test("handleChunkRetries enqueues another chunk when retries remain", async () => {
    const sleep = jest.fn().mockResolvedValue(undefined);
    const enqueueRemaining = jest.fn().mockResolvedValue(undefined);
    const finalizeAsError = jest.fn().mockResolvedValue(undefined);

    await handleChunkRetries(
      { userId: "user-1", remainingIds: ["tx-a", "tx-b"] },
      { sleep, enqueueRemaining, finalizeAsError }
    );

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

    await handleChunkRetries(
      {
        userId: "user-1",
        remainingIds: ["tx-a"],
        retryCount: MAX_CHUNK_RETRIES,
      },
      { sleep, enqueueRemaining, finalizeAsError }
    );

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
        tags: {
          domain: "categorization",
          stage: "retry-exhausted",
          severity: "warning",
        },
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
