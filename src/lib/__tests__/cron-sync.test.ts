import {
  enqueueDailyOpenFinanceSync,
  markStaleSyncJobs,
  syncUnifiedTransactionsForUsers,
} from "../cron-sync";
import { SyncTrigger } from "@prisma/client";

jest.mock("@/open-finance/enqueue-sync-job", () => ({
  enqueueSyncJob: jest.fn(),
}));
const { enqueueSyncJob } = jest.requireMock("@/open-finance/enqueue-sync-job");

jest.mock("../sync-new-unified-transactions", () => ({
  syncNewUnifiedTransactionsWithoutCategories: jest.fn(),
}));
const { syncNewUnifiedTransactionsWithoutCategories } = jest.requireMock(
  "../sync-new-unified-transactions"
);

jest.mock("../prisma", () => ({
  prisma: {
    user: {
      findMany: jest.fn(),
    },
    syncJob: {
      updateMany: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("../prisma");

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));
const Sentry = jest.requireMock("@sentry/nextjs");

let logSpy: jest.SpyInstance;
let errorSpy: jest.SpyInstance;
let warnSpy: jest.SpyInstance;

describe("enqueueDailyOpenFinanceSync", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
    errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    logSpy.mockRestore();
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it("enqueues one job per user with trigger CRON", async () => {
    prisma.user.findMany.mockResolvedValue([
      { id: "u1", name: "User 1" },
      { id: "u2", name: "User 2" },
    ]);
    enqueueSyncJob
      .mockResolvedValueOnce({
        jobId: "job-1",
        status: "PENDING",
        enqueued: true,
      })
      .mockResolvedValueOnce({
        jobId: "job-2",
        status: "PENDING",
        enqueued: false,
      });

    const summary = await enqueueDailyOpenFinanceSync();

    expect(enqueueSyncJob).toHaveBeenNthCalledWith(1, {
      userId: "u1",
      trigger: SyncTrigger.CRON,
    });
    expect(enqueueSyncJob).toHaveBeenNthCalledWith(2, {
      userId: "u2",
      trigger: SyncTrigger.CRON,
    });
    expect(summary.status).toBe("completed");
    expect(summary.results).toEqual([
      { userId: "u1", userName: "User 1", success: true, jobId: "job-1" },
      { userId: "u2", userName: "User 2", success: true, jobId: "job-2" },
    ]);
  });

  it("marks user result as failed when enqueue throws", async () => {
    prisma.user.findMany.mockResolvedValue([{ id: "u1", name: "User 1" }]);
    enqueueSyncJob.mockRejectedValue(new Error("boom"));

    const summary = await enqueueDailyOpenFinanceSync();

    expect(summary.status).toBe("completed");
    expect(summary.results).toEqual([
      { userId: "u1", userName: "User 1", success: false, error: "boom" },
    ]);
    expect(Sentry.captureException).toHaveBeenCalled();
  });

  it("returns status error when fetching users fails", async () => {
    prisma.user.findMany.mockRejectedValue(new Error("db down"));

    const summary = await enqueueDailyOpenFinanceSync();

    expect(summary.status).toBe("error");
    expect(Sentry.captureException).toHaveBeenCalled();
  });

  it("marks stale sync jobs as ERROR", async () => {
    prisma.syncJob.updateMany
      .mockResolvedValueOnce({ count: 1 }) // for running jobs
      .mockResolvedValueOnce({ count: 1 }); // for pending jobs

    const result = await markStaleSyncJobs();

    expect(prisma.syncJob.updateMany).toHaveBeenCalledTimes(2);
    expect(prisma.syncJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "RUNNING",
        }),
        data: expect.objectContaining({
          status: "ERROR",
        }),
      })
    );
    expect(result.updated).toBe(2);
  });

  it("captures per-user errors when unified transactions sync fails", async () => {
    syncNewUnifiedTransactionsWithoutCategories.mockRejectedValue(
      new Error("sync failed")
    );

    const result = await syncUnifiedTransactionsForUsers(["u1"]);

    expect(result.usersFailed).toBe(1);
    expect(result.errors).toEqual([{ userId: "u1", error: "sync failed" }]);
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        level: "warning",
        tags: expect.objectContaining({
          domain: "sync",
          stage: "syncUnifiedTransactionsForUsers",
          severity: "non-fatal",
        }),
        extra: expect.objectContaining({
          userId: "u1",
          logTags: "action=enqueue trigger=cron scope=open_finance",
        }),
      })
    );
  });
});
