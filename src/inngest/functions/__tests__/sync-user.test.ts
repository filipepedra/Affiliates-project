jest.mock("../../client", () => ({
  inngest: {
    createFunction: jest.fn(
      (
        _config: unknown,
        _event: unknown,
        handler: (input: unknown) => Promise<unknown>
      ) => handler
    ),
  },
}));

jest.mock("@/open-finance/syncUserPipeline", () => ({
  syncUserPipeline: jest.fn(),
}));
const { syncUserPipeline } = jest.requireMock(
  "@/open-finance/syncUserPipeline"
);

jest.mock("@/lib/prisma", () => ({
  prisma: {
    syncJob: {
      update: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@/lib/telemetry/sync-errors", () => ({
  SyncTelemetry: {
    setContextTags: jest.fn(),
    captureUserError: jest.fn(),
  },
}));
const { SyncTelemetry } = jest.requireMock("@/lib/telemetry/sync-errors");

jest.mock("@/open-finance/consent-replay", () => ({
  runConsentReplayAfterSyncFinalization: jest.fn(),
}));
const { runConsentReplayAfterSyncFinalization } = jest.requireMock(
  "@/open-finance/consent-replay"
);

import { syncUser } from "../sync-user";
const syncUserHandler = syncUser as unknown as (input: {
  event: {
    data: {
      userId: string;
      jobId: string;
    };
  };
}) => Promise<unknown>;

describe("sync-user function", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns ok when pipeline succeeds", async () => {
    syncUserPipeline.mockResolvedValue(undefined);

    const response = await syncUserHandler({
      event: {
        data: {
          userId: "user-1",
          jobId: "job-1",
        },
      },
    });

    expect(response).toEqual({ ok: true });
    expect(prisma.syncJob.update).not.toHaveBeenCalled();
    expect(runConsentReplayAfterSyncFinalization).not.toHaveBeenCalled();
  });

  it("updates job and tries replay when pipeline fails", async () => {
    const fatalError = new Error("sync failed");
    syncUserPipeline.mockRejectedValue(fatalError);
    prisma.syncJob.update.mockResolvedValue({});
    runConsentReplayAfterSyncFinalization.mockResolvedValue(undefined);

    await expect(
      syncUserHandler({
        event: {
          data: {
            userId: "user-2",
            jobId: "job-2",
          },
        },
      })
    ).rejects.toThrow("sync failed");

    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-2" },
        data: expect.objectContaining({
          status: "ERROR",
        }),
      })
    );
    expect(runConsentReplayAfterSyncFinalization).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: "job-2",
        userId: "user-2",
        stage: "inngest-sync-user-replay-enqueue-failed",
      })
    );
  });

  it("captures update failure as non-fatal and rethrows original error", async () => {
    const fatalError = new Error("pipeline exploded");
    const updateError = new Error("update failed");
    syncUserPipeline.mockRejectedValue(fatalError);
    prisma.syncJob.update.mockRejectedValue(updateError);

    await expect(
      syncUserHandler({
        event: {
          data: {
            userId: "user-3",
            jobId: "job-3",
          },
        },
      })
    ).rejects.toThrow("pipeline exploded");

    expect(runConsentReplayAfterSyncFinalization).not.toHaveBeenCalled();
    expect(SyncTelemetry.captureUserError).toHaveBeenCalledWith(
      "user-3",
      updateError,
      expect.objectContaining({
        stage: "inngest-sync-user-update-job-failed",
        jobId: "job-3",
      }),
      "non-fatal"
    );
  });
});
