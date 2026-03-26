import { SyncJobStatus, SyncTrigger } from "@prisma/client";
import {
  enqueueConsentReplayIfRequested,
  requestConsentReplayOnActiveJob,
  MAX_CONSENT_REPLAY_SAMPLE_SIZE,
} from "@/open-finance/consent-replay";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    syncJob: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@/open-finance/enqueue-sync-job", () => ({
  enqueueSyncJob: jest.fn(),
}));
const { enqueueSyncJob } = jest.requireMock("@/open-finance/enqueue-sync-job");

describe("consent-replay", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("requests replay metadata on active job", async () => {
    prisma.syncJob.findFirst.mockResolvedValue({
      id: "job-1",
      status: SyncJobStatus.RUNNING,
      meta: {},
      updatedAt: new Date("2026-01-01T10:00:00.000Z"),
    });
    prisma.syncJob.updateMany.mockResolvedValue({ count: 1 });

    const requested = await requestConsentReplayOnActiveJob({
      jobId: "job-1",
      userId: "user-1",
      transitionCount: 2,
      consentIdsSample: ["consent-1"],
    });

    expect(requested).toBe(true);
    expect(prisma.syncJob.findFirst).toHaveBeenCalledWith({
      where: { id: "job-1", userId: "user-1" },
      select: expect.any(Object),
    });
    expect(prisma.syncJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "job-1",
          userId: "user-1",
          status: { in: [SyncJobStatus.PENDING, SyncJobStatus.RUNNING] },
        }),
        data: expect.objectContaining({
          meta: expect.objectContaining({
            consentReplayRequested: true,
            consentReplayRequestedCount: 2,
            consentReplayRequestedSample: ["consent-1"],
          }),
        }),
      })
    );
  });

  it("retries optimistic update when there is a conflict", async () => {
    prisma.syncJob.findFirst
      .mockResolvedValueOnce({
        id: "job-2",
        status: SyncJobStatus.RUNNING,
        meta: {},
        updatedAt: new Date("2026-01-01T10:00:00.000Z"),
      })
      .mockResolvedValueOnce({
        id: "job-2",
        status: SyncJobStatus.RUNNING,
        meta: { consentReplayRequestedCount: 1 },
        updatedAt: new Date("2026-01-01T10:00:01.000Z"),
      });
    prisma.syncJob.updateMany
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 });

    const requested = await requestConsentReplayOnActiveJob({
      jobId: "job-2",
      userId: "user-2",
      transitionCount: 1,
      consentIdsSample: ["consent-1"],
    });

    expect(requested).toBe(true);
    expect(prisma.syncJob.updateMany).toHaveBeenCalledTimes(2);
  });

  it("returns false when all optimistic retries are exhausted", async () => {
    prisma.syncJob.findFirst.mockResolvedValue({
      id: "job-3",
      status: SyncJobStatus.RUNNING,
      meta: {},
      updatedAt: new Date("2026-01-01T10:00:00.000Z"),
    });
    prisma.syncJob.updateMany.mockResolvedValue({ count: 0 });

    const requested = await requestConsentReplayOnActiveJob({
      jobId: "job-3",
      userId: "user-3",
      transitionCount: 1,
      consentIdsSample: ["consent-1"],
    });

    expect(requested).toBe(false);
    expect(prisma.syncJob.updateMany).toHaveBeenCalledTimes(3);
  });

  it("returns false when job does not exist or is not active", async () => {
    prisma.syncJob.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: "job-4",
      status: SyncJobStatus.SUCCESS,
      meta: {},
      updatedAt: new Date("2026-01-01T10:00:00.000Z"),
    });

    const missing = await requestConsentReplayOnActiveJob({
      jobId: "job-404",
      userId: "user-4",
      transitionCount: 1,
      consentIdsSample: ["consent-1"],
    });
    const inactive = await requestConsentReplayOnActiveJob({
      jobId: "job-4",
      userId: "user-4",
      transitionCount: 1,
      consentIdsSample: ["consent-1"],
    });

    expect(missing).toBe(false);
    expect(inactive).toBe(false);
    expect(prisma.syncJob.updateMany).not.toHaveBeenCalled();
  });

  it("merges replay metadata count/sample defensively", async () => {
    prisma.syncJob.findFirst.mockResolvedValue({
      id: "job-5",
      status: SyncJobStatus.PENDING,
      meta: {
        consentReplayRequestedCount: 3,
        consentReplayRequestedSample: [
          "existing-1",
          "existing-2",
          "",
          "existing-1",
        ],
      },
      updatedAt: new Date("2026-01-01T10:00:00.000Z"),
    });
    prisma.syncJob.updateMany.mockResolvedValue({ count: 1 });

    await requestConsentReplayOnActiveJob({
      jobId: "job-5",
      userId: "user-5",
      transitionCount: Number.NaN,
      consentIdsSample: [
        "existing-2",
        "incoming-1",
        "",
        "incoming-1",
        "incoming-2",
        "incoming-3",
        "incoming-4",
        "incoming-5",
      ],
    });

    const updateCall = prisma.syncJob.updateMany.mock.calls[0][0];
    expect(updateCall.data.meta.consentReplayRequestedCount).toBe(4);
    expect(updateCall.data.meta.consentReplayRequestedSample).toEqual([
      "existing-1",
      "existing-2",
      "incoming-1",
      "incoming-2",
      "incoming-3",
    ]);
    expect(updateCall.data.meta.consentReplayRequestedSample).toHaveLength(
      MAX_CONSENT_REPLAY_SAMPLE_SIZE
    );
  });

  it("does not enqueue replay when flag is not requested", async () => {
    prisma.syncJob.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        meta: {},
      });

    const missing = await enqueueConsentReplayIfRequested({
      jobId: "job-missing",
      userId: "user-1",
    });
    const flagOff = await enqueueConsentReplayIfRequested({
      jobId: "job-flag-off",
      userId: "user-1",
    });

    expect(missing).toEqual({ requested: false, enqueued: false });
    expect(flagOff).toEqual({ requested: false, enqueued: false });
    expect(enqueueSyncJob).not.toHaveBeenCalled();
  });

  it("enqueues replay when replay flag is requested", async () => {
    prisma.syncJob.findUnique.mockResolvedValue({
      meta: { consentReplayRequested: true },
    });
    enqueueSyncJob.mockResolvedValue({
      jobId: "job-next",
      enqueued: true,
      status: SyncJobStatus.PENDING,
    });

    const replay = await enqueueConsentReplayIfRequested({
      jobId: "job-replay",
      userId: "user-9",
    });

    expect(replay).toEqual({
      requested: true,
      enqueued: true,
      status: SyncJobStatus.PENDING,
      replayJobId: "job-next",
    });
    expect(enqueueSyncJob).toHaveBeenCalledWith({
      userId: "user-9",
      trigger: SyncTrigger.CLIENT,
    });
  });
});
