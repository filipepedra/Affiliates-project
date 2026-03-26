import { enqueueSyncJob } from "./enqueue-sync-job";
import { SyncJobStatus, SyncTrigger } from "@prisma/client";

jest.mock("@/lib/prisma", () => {
  const syncJob = {
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const prisma = {
    syncJob,
    $transaction: jest.fn(
      async (cb: (tx: { syncJob: typeof syncJob }) => unknown) =>
        cb({ syncJob })
    ),
  };
  return { prisma };
});
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@/inngest/client", () => {
  return {
    inngest: { send: jest.fn() },
  };
});
const { inngest } = jest.requireMock("@/inngest/client");

jest.mock("@sentry/nextjs", () => ({
  addBreadcrumb: jest.fn(),
  captureException: jest.fn(),
}));
const Sentry = jest.requireMock("@sentry/nextjs");

const userId = "user-1";
const trigger = SyncTrigger.SCRIPT;

describe("enqueueSyncJob", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("creates a new job and enqueues event", async () => {
    prisma.syncJob.findUnique.mockResolvedValue(null);
    prisma.syncJob.create.mockResolvedValue({
      id: "job-new",
      status: SyncJobStatus.QUEUED,
    });
    prisma.syncJob.update.mockResolvedValue({
      id: "job-new",
      status: SyncJobStatus.PENDING,
    });
    inngest.send.mockResolvedValue(undefined);

    const result = await enqueueSyncJob({ userId, trigger });

    expect(prisma.syncJob.create).toHaveBeenCalled();
    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-new" },
        data: expect.objectContaining({ status: SyncJobStatus.PENDING }),
      })
    );
    expect(inngest.send).toHaveBeenCalledWith({
      name: "open-finance/sync.requested",
      data: { jobId: "job-new", userId, trigger },
    });
    expect(result).toEqual({
      jobId: "job-new",
      status: SyncJobStatus.PENDING,
      enqueued: true,
    });
    expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({
        category: "sync.enqueue",
        data: expect.objectContaining({ outcome: "enqueue" }),
      })
    );
  });

  it("returns reuse when job already pending/running and does not enqueue", async () => {
    prisma.syncJob.findUnique.mockResolvedValue({
      id: "job-existing",
      status: SyncJobStatus.PENDING,
      startedAt: new Date("2026-02-08T19:00:00.000Z"),
      updatedAt: new Date("2026-02-08T19:01:00.000Z"),
    });

    const result = await enqueueSyncJob({ userId, trigger });

    expect(inngest.send).not.toHaveBeenCalled();
    expect(result).toEqual({
      jobId: "job-existing",
      status: SyncJobStatus.PENDING,
      enqueued: false,
    });
    expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          outcome: "reuse",
          jobId: "job-existing",
        }),
      })
    );
  });

  it("re-enqueues when pending job is stale", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-02-08T19:10:00.000Z"));
    try {
      prisma.syncJob.findUnique.mockResolvedValue({
        id: "job-stale",
        status: SyncJobStatus.PENDING,
        startedAt: null,
        updatedAt: new Date("2026-02-08T19:00:00.000Z"),
      });
      prisma.syncJob.update
        .mockResolvedValueOnce({
          id: "job-stale",
          status: SyncJobStatus.QUEUED,
        })
        .mockResolvedValueOnce({
          id: "job-stale",
          status: SyncJobStatus.PENDING,
        });
      inngest.send.mockResolvedValue(undefined);

      const result = await enqueueSyncJob({ userId, trigger });

      expect(prisma.syncJob.update).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          where: { dedupeKey: `${userId}:sync` },
          data: expect.objectContaining({
            status: SyncJobStatus.QUEUED,
            trigger,
          }),
        })
      );
      expect(inngest.send).toHaveBeenCalledWith({
        name: "open-finance/sync.requested",
        data: { jobId: "job-stale", userId, trigger },
      });
      expect(result).toEqual({
        jobId: "job-stale",
        status: SyncJobStatus.PENDING,
        enqueued: true,
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it("re-enqueues when running job is stale", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-02-08T20:36:00.000Z"));
    try {
      prisma.syncJob.findUnique.mockResolvedValue({
        id: "job-running-stale",
        status: SyncJobStatus.RUNNING,
        startedAt: new Date("2026-02-08T20:00:00.000Z"),
        updatedAt: new Date("2026-02-08T20:00:00.000Z"),
      });
      prisma.syncJob.update
        .mockResolvedValueOnce({
          id: "job-running-stale",
          status: SyncJobStatus.QUEUED,
        })
        .mockResolvedValueOnce({
          id: "job-running-stale",
          status: SyncJobStatus.PENDING,
        });
      inngest.send.mockResolvedValue(undefined);

      const result = await enqueueSyncJob({ userId, trigger });

      expect(prisma.syncJob.update).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          where: { dedupeKey: `${userId}:sync` },
          data: expect.objectContaining({
            status: SyncJobStatus.QUEUED,
            trigger,
          }),
        })
      );
      expect(inngest.send).toHaveBeenCalledWith({
        name: "open-finance/sync.requested",
        data: { jobId: "job-running-stale", userId, trigger },
      });
      expect(result).toEqual({
        jobId: "job-running-stale",
        status: SyncJobStatus.PENDING,
        enqueued: true,
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it("updates completed job and enqueues", async () => {
    prisma.syncJob.findUnique.mockResolvedValue({
      id: "job-old",
      status: SyncJobStatus.ERROR,
    });
    prisma.syncJob.update.mockResolvedValue({
      id: "job-old",
      status: SyncJobStatus.QUEUED,
    });
    inngest.send.mockResolvedValue(undefined);

    const result = await enqueueSyncJob({ userId, trigger });

    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { dedupeKey: `${userId}:sync` },
        data: expect.objectContaining({
          status: SyncJobStatus.QUEUED,
          trigger,
        }),
      })
    );
    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-old" },
        data: expect.objectContaining({ status: SyncJobStatus.PENDING }),
      })
    );
    expect(inngest.send).toHaveBeenCalled();
    expect(result).toEqual({
      jobId: "job-old",
      status: SyncJobStatus.PENDING,
      enqueued: true,
    });
  });

  it("marks job as QUEUED when enqueue fails", async () => {
    prisma.syncJob.findUnique.mockResolvedValue(null);
    prisma.syncJob.create.mockResolvedValue({
      id: "job-fail",
      status: SyncJobStatus.QUEUED,
    });
    inngest.send.mockRejectedValue(new Error("network down"));
    prisma.syncJob.update.mockResolvedValue({
      id: "job-fail",
      status: SyncJobStatus.QUEUED,
    });

    const result = await enqueueSyncJob({ userId, trigger });

    expect(result).toEqual({
      jobId: "job-fail",
      status: SyncJobStatus.QUEUED,
      enqueued: false,
    });

    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-fail" },
        data: expect.objectContaining({
          status: SyncJobStatus.QUEUED,
          message: "Aguardando envio para processamento.",
        }),
      })
    );
    expect(Sentry.captureException).toHaveBeenCalled();
  });

  it("retries queued job on concurrent requests", async () => {
    prisma.syncJob.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: "job-concurrent",
        status: SyncJobStatus.QUEUED,
      });
    prisma.syncJob.create.mockResolvedValueOnce({
      id: "job-concurrent",
      status: SyncJobStatus.QUEUED,
    });
    prisma.syncJob.update.mockResolvedValue({
      id: "job-concurrent",
      status: SyncJobStatus.PENDING,
    });
    inngest.send.mockResolvedValue(undefined);

    const [first, second] = await Promise.all([
      enqueueSyncJob({ userId, trigger }),
      enqueueSyncJob({ userId, trigger }),
    ]);

    expect(first).toEqual({
      jobId: "job-concurrent",
      status: SyncJobStatus.PENDING,
      enqueued: true,
    });
    expect(second).toEqual({
      jobId: "job-concurrent",
      status: SyncJobStatus.PENDING,
      enqueued: true,
    });
    expect(inngest.send).toHaveBeenCalledTimes(2);
  });
});
