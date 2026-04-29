import {
  enqueueFinancialSnapshotRebuildNonFatal,
  enqueueFinancialSnapshotRebuildBatch,
} from "./build-snapshot-triggers";

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
  withScope: jest.fn((callback: (scope: { setUser: jest.Mock }) => void) =>
    callback({ setUser: jest.fn() })
  ),
}));
const Sentry = jest.requireMock("@sentry/nextjs");

jest.mock("@/inngest/client", () => ({
  inngest: { send: jest.fn() },
}));
const { inngest } = jest.requireMock("@/inngest/client");

beforeEach(() => {
  jest.clearAllMocks();
});

describe("enqueueFinancialSnapshotRebuildNonFatal", () => {
  test("returns true and sends event on success", async () => {
    inngest.send.mockResolvedValue({});
    const ok = await enqueueFinancialSnapshotRebuildNonFatal(
      { userId: "user-1", reason: "sync_completed" },
      { stage: "test" }
    );
    expect(ok).toBe(true);
    expect(inngest.send).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "snapshot/rebuild.requested",
        data: expect.objectContaining({ userId: "user-1" }),
      })
    );
  });

  test("returns false and captures exception without throwing when send fails", async () => {
    const error = new Error("network failure");
    inngest.send.mockRejectedValue(error);

    const ok = await enqueueFinancialSnapshotRebuildNonFatal(
      { userId: "user-1", reason: "sync_completed" },
      { stage: "test-stage" }
    );

    expect(ok).toBe(false);
    expect(Sentry.withScope).toHaveBeenCalled();
    expect(Sentry.captureException).toHaveBeenCalledWith(
      error,
      expect.objectContaining({
        level: "warning",
        tags: expect.objectContaining({
          domain: "financial_snapshot",
          stage: "test-stage",
        }),
      })
    );
  });
});

describe("enqueueFinancialSnapshotRebuildBatch", () => {
  test("returns 0 for an empty request list", async () => {
    const count = await enqueueFinancialSnapshotRebuildBatch([], {
      stage: "test",
    });
    expect(count).toBe(0);
    expect(inngest.send).not.toHaveBeenCalled();
  });

  test("sends all events in a single call when below the batch limit", async () => {
    inngest.send.mockResolvedValue({});
    const requests = [
      { userId: "u1", reason: "daily_cron" as const },
      { userId: "u2", reason: "daily_cron" as const },
    ];
    const count = await enqueueFinancialSnapshotRebuildBatch(requests, {
      stage: "test",
    });
    expect(count).toBe(2);
    expect(inngest.send).toHaveBeenCalledTimes(1);
    expect(inngest.send).toHaveBeenCalledWith([
      expect.objectContaining({ data: expect.objectContaining({ userId: "u1" }) }),
      expect.objectContaining({ data: expect.objectContaining({ userId: "u2" }) }),
    ]);
  });

  test("returns zero and captures exception when batch send fails", async () => {
    const error = new Error("inngest unavailable");
    inngest.send.mockRejectedValue(error);

    const count = await enqueueFinancialSnapshotRebuildBatch(
      [{ userId: "u1", reason: "daily_cron" }],
      { stage: "test-batch" }
    );

    expect(count).toBe(0);
    expect(Sentry.captureException).toHaveBeenCalledWith(
      error,
      expect.objectContaining({
        level: "warning",
        tags: expect.objectContaining({
          domain: "financial_snapshot",
          stage: "test-batch",
        }),
      })
    );
  });
});
