import { enqueueDailyOpenFinanceSync } from "../cron-sync";
import { SyncMode, SyncTrigger } from "@prisma/client";

jest.mock("@/open-finance/enqueue-sync-job", () => ({
  enqueueSyncJob: jest.fn(),
}));
const { enqueueSyncJob } = jest.requireMock("@/open-finance/enqueue-sync-job");

jest.mock("../prisma", () => ({
  prisma: {
    user: {
      findMany: jest.fn(),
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

describe("enqueueDailyOpenFinanceSync", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
    errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    logSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it("enqueues one job per user with trigger CRON and mode INCREMENTAL", async () => {
    prisma.user.findMany.mockResolvedValue([
      { id: "u1", name: "User 1" },
      { id: "u2", name: "User 2" },
    ]);
    enqueueSyncJob
      .mockResolvedValueOnce({ jobId: "job-1", status: "PENDING", enqueued: true })
      .mockResolvedValueOnce({ jobId: "job-2", status: "PENDING", enqueued: false });

    const summary = await enqueueDailyOpenFinanceSync();

    expect(enqueueSyncJob).toHaveBeenNthCalledWith(1, {
      userId: "u1",
      mode: SyncMode.INCREMENTAL,
      trigger: SyncTrigger.CRON,
    });
    expect(enqueueSyncJob).toHaveBeenNthCalledWith(2, {
      userId: "u2",
      mode: SyncMode.INCREMENTAL,
      trigger: SyncTrigger.CRON,
    });
    expect(summary.status).toBe("completed");
    expect(summary.results).toEqual([
      { userId: "u1", userName: "User 1", success: true },
      { userId: "u2", userName: "User 2", success: true },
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
});
