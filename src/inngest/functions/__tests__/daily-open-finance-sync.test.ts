import * as Sentry from "@sentry/nextjs";
import { runDailyOpenFinanceSync } from "../daily-open-finance-sync";
import {
  enqueueDailyOpenFinanceSync,
  markStaleSyncJobs,
  type SyncSummary,
} from "@/lib/cron-sync";
import { SyncTelemetry } from "@/lib/telemetry/sync-errors";

jest.mock("@sentry/nextjs", () => ({
  captureMessage: jest.fn(),
}));

jest.mock("@/lib/cron-sync", () => ({
  enqueueDailyOpenFinanceSync: jest.fn(),
  markStaleSyncJobs: jest.fn(),
}));

jest.mock("@/lib/telemetry/sync-errors", () => ({
  SyncTelemetry: {
    captureStepError: jest.fn(),
  },
}));

const mockedMarkStaleSyncJobs = markStaleSyncJobs as jest.MockedFunction<
  typeof markStaleSyncJobs
>;
const mockedEnqueueDailyOpenFinanceSync =
  enqueueDailyOpenFinanceSync as jest.MockedFunction<
    typeof enqueueDailyOpenFinanceSync
  >;
const mockedCaptureMessage = Sentry.captureMessage as jest.MockedFunction<
  typeof Sentry.captureMessage
>;
const mockedCaptureStepError =
  SyncTelemetry.captureStepError as jest.MockedFunction<
    typeof SyncTelemetry.captureStepError
  >;
let warnSpy: jest.SpyInstance;

const completedSummary: SyncSummary = {
  status: "completed",
  duration: "123ms",
  message: "Jobs enqueued",
  results: [
    { userId: "u1", userName: "User 1", success: true, jobId: "job-1" },
    { userId: "u2", userName: "User 2", success: false, error: "failed" },
  ],
};

describe("daily-open-finance-sync", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    mockedMarkStaleSyncJobs.mockResolvedValue({
      updated: 0,
      staleSince: new Date("2026-01-01T00:00:00.000Z"),
      stalePendingSince: new Date("2026-01-01T00:00:00.000Z"),
    });
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it("runs markStaleSyncJobs and enqueueDailyOpenFinanceSync and returns metrics on success", async () => {
    mockedEnqueueDailyOpenFinanceSync.mockResolvedValue(completedSummary);

    let tick = 0;
    const result = await runDailyOpenFinanceSync({
      markStaleSyncJobs: mockedMarkStaleSyncJobs,
      enqueueDailyOpenFinanceSync: mockedEnqueueDailyOpenFinanceSync,
      captureMessage: mockedCaptureMessage,
      now: () => ++tick * 100,
    });

    expect(mockedMarkStaleSyncJobs).toHaveBeenCalledTimes(1);
    expect(mockedEnqueueDailyOpenFinanceSync).toHaveBeenCalledTimes(1);
    expect(result.summary).toEqual(completedSummary);
    expect(result.metrics).toEqual({
      usersAttempted: 2,
      usersSucceeded: 1,
      usersFailed: 1,
    });
    expect(result.durationMs).toBe(100);
    expect(mockedCaptureMessage).toHaveBeenNthCalledWith(
      1,
      "inngest.sync-open-finance.started",
      expect.objectContaining({
        tags: expect.objectContaining({
          heartbeat_status: "started",
          trigger_source: "inngest-cron",
        }),
      })
    );
    expect(mockedCaptureMessage).toHaveBeenNthCalledWith(
      2,
      "inngest.sync-open-finance.completed",
      expect.objectContaining({
        extra: expect.objectContaining({
          usersAttempted: 2,
          usersSucceeded: 1,
          usersFailed: 1,
        }),
      })
    );
  });

  it("throws when enqueueDailyOpenFinanceSync returns status error to allow Inngest retry", async () => {
    mockedEnqueueDailyOpenFinanceSync.mockResolvedValue({
      ...completedSummary,
      status: "error",
      message: "db unavailable",
    });

    await expect(
      runDailyOpenFinanceSync({
        markStaleSyncJobs: mockedMarkStaleSyncJobs,
        enqueueDailyOpenFinanceSync: mockedEnqueueDailyOpenFinanceSync,
        captureMessage: mockedCaptureMessage,
        now: Date.now,
      })
    ).rejects.toThrow("db unavailable");

    expect(mockedCaptureMessage).toHaveBeenCalledWith(
      "inngest.sync-open-finance.failed",
      expect.objectContaining({
        level: "error",
        extra: expect.objectContaining({
          usersAttempted: 2,
          usersSucceeded: 1,
          usersFailed: 1,
          errorMessage: "db unavailable",
        }),
      })
    );
  });

  it("continues enqueue when markStaleSyncJobs fails and records non-fatal telemetry", async () => {
    const staleError = new Error("mark stale failed");
    mockedMarkStaleSyncJobs.mockRejectedValue(staleError);
    mockedEnqueueDailyOpenFinanceSync.mockResolvedValue(completedSummary);

    const result = await runDailyOpenFinanceSync({
      markStaleSyncJobs: mockedMarkStaleSyncJobs,
      enqueueDailyOpenFinanceSync: mockedEnqueueDailyOpenFinanceSync,
      captureMessage: mockedCaptureMessage,
      now: Date.now,
    });

    expect(mockedEnqueueDailyOpenFinanceSync).toHaveBeenCalledTimes(1);
    expect(result.summary).toEqual(completedSummary);
    expect(mockedCaptureStepError).toHaveBeenCalledWith(
      "inngest-daily-open-finance-sync-mark-stale-failed",
      staleError,
      { functionId: "daily-open-finance-sync", step: "markStaleSyncJobs" },
      "non-fatal"
    );
    expect(console.warn).toHaveBeenCalledWith(
      "⚠️ Failed to mark stale sync jobs:",
      staleError
    );
  });

  it("propagates enqueue errors and records fatal telemetry", async () => {
    const enqueueError = new Error("enqueue failed");
    mockedEnqueueDailyOpenFinanceSync.mockRejectedValue(enqueueError);

    await expect(
      runDailyOpenFinanceSync({
        markStaleSyncJobs: mockedMarkStaleSyncJobs,
        enqueueDailyOpenFinanceSync: mockedEnqueueDailyOpenFinanceSync,
        captureMessage: mockedCaptureMessage,
        now: Date.now,
      })
    ).rejects.toThrow("enqueue failed");

    expect(mockedCaptureMessage).toHaveBeenCalledWith(
      "inngest.sync-open-finance.failed",
      expect.objectContaining({
        level: "error",
        extra: expect.objectContaining({
          errorMessage: "enqueue failed",
        }),
      })
    );
    expect(mockedCaptureStepError).toHaveBeenCalledWith(
      "inngest-daily-open-finance-sync-failed",
      enqueueError,
      { functionId: "daily-open-finance-sync" },
      "fatal"
    );
  });
});
