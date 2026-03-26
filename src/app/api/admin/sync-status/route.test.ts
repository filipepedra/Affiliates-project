jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));
const { auth } = jest.requireMock("@clerk/nextjs/server");

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
    },
    syncJob: {
      findMany: jest.fn(),
    },
    unifiedTransactions: {
      groupBy: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

import { POST } from "./route";

function buildRequest(body: unknown) {
  return new Request("http://localhost/api/admin/sync-status", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/admin/sync-status", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    auth.mockResolvedValue({ userId: "clerk-admin" });
    prisma.user.findUnique.mockResolvedValue({
      id: "admin-1",
      accessLevel: "ADMIN",
    });
    prisma.syncJob.findMany.mockResolvedValue([]);
    prisma.unifiedTransactions.groupBy.mockResolvedValue([]);
  });

  it("returns 401 when unauthenticated", async () => {
    auth.mockResolvedValue({ userId: null });

    const response = await POST(buildRequest({ runId: "run-1", jobIds: [] }));

    expect(response.status).toBe(401);
  });

  it("returns 403 for non-admin users", async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      accessLevel: "USER",
    });

    const response = await POST(
      buildRequest({ runId: "run-1", jobIds: ["job-1"] })
    );

    expect(response.status).toBe(403);
  });

  it("returns a done state for an empty batch", async () => {
    const response = await POST(buildRequest({ runId: "run-1", jobIds: [] }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.isProcessing).toBe(false);
    expect(data.sync.totalJobs).toBe(0);
    expect(data.categorization.phase).toBe("done");
  });

  it("returns 400 when runId has invalid format", async () => {
    const response = await POST(
      buildRequest({ runId: "run id with spaces", jobIds: ["job-1"] })
    );
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe("Invalid runId format");
  });

  it("returns 400 when jobIds array is too large", async () => {
    const response = await POST(
      buildRequest({
        runId: "run-1",
        jobIds: Array.from({ length: 1001 }, (_, index) => `job-${index}`),
      })
    );
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe("jobIds array too large (max 1000)");
  });

  it("returns 400 when a jobId has invalid format", async () => {
    const response = await POST(
      buildRequest({ runId: "run-1", jobIds: ["job-1", "bad job"] })
    );
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe("Invalid jobIds format");
  });

  it("returns processing metrics while batch is running", async () => {
    prisma.syncJob.findMany.mockResolvedValue([
      {
        id: "job-1",
        userId: "user-1",
        status: "RUNNING",
        step: "accounts-details",
        progressPct: 20,
        message: "Accounts syncing",
        meta: {},
        updatedAt: new Date("2026-02-09T10:00:00.000Z"),
      },
      {
        id: "job-2",
        userId: "user-2",
        status: "SUCCESS",
        step: "categorization-enqueued",
        progressPct: 100,
        message: "Sync completed",
        meta: { categorizationTotal: 10 },
        updatedAt: new Date("2026-02-09T10:01:00.000Z"),
      },
    ]);
    prisma.unifiedTransactions.groupBy.mockResolvedValueOnce([
      { userId: "user-2", _count: { _all: 4 } },
    ]);

    const response = await POST(
      buildRequest({ runId: "run-1", jobIds: ["job-1", "job-2"] })
    );
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.isProcessing).toBe(true);
    expect(data.sync.totalJobs).toBe(2);
    expect(data.sync.finishedJobs).toBe(1);
    expect(data.sync.runningJobs).toBe(1);
    expect(data.sync.failedJobs).toBe(0);
    expect(data.categorization.phase).toBe("done");
    expect(data.categorization.totalDiscovered).toBe(10);
    expect(data.categorization.remaining).toBe(4);
    expect(prisma.unifiedTransactions.groupBy).toHaveBeenCalledTimes(1);
  });

  it("returns done state when all jobs finish successfully", async () => {
    prisma.syncJob.findMany.mockResolvedValue([
      {
        id: "job-1",
        userId: "user-1",
        status: "SUCCESS",
        step: "categorization-enqueued",
        progressPct: 100,
        message: "Sync completed",
        meta: { categorizationTotal: 7 },
        updatedAt: new Date("2026-02-09T11:00:00.000Z"),
      },
    ]);
    prisma.unifiedTransactions.groupBy.mockResolvedValueOnce([]);

    const response = await POST(
      buildRequest({ runId: "run-1", jobIds: ["job-1"] })
    );
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.isProcessing).toBe(false);
    expect(data.sync.progressPct).toBe(100);
    expect(data.sync.failedJobs).toBe(0);
    expect(data.categorization.phase).toBe("done");
    expect(data.categorization.progressPct).toBe(100);
  });

  it("returns done with failures when at least one job failed", async () => {
    prisma.syncJob.findMany.mockResolvedValue([
      {
        id: "job-1",
        userId: "user-1",
        status: "ERROR",
        step: "accounts-details",
        progressPct: 40,
        message: "Failed",
        meta: {},
        updatedAt: new Date("2026-02-09T11:00:00.000Z"),
      },
      {
        id: "job-2",
        userId: "user-2",
        status: "SUCCESS",
        step: "categorization-enqueued",
        progressPct: 100,
        message: "Sync completed",
        meta: { categorizationTotal: 0 },
        updatedAt: new Date("2026-02-09T11:02:00.000Z"),
      },
    ]);
    prisma.unifiedTransactions.groupBy.mockResolvedValueOnce([]);

    const response = await POST(
      buildRequest({ runId: "run-2", jobIds: ["job-1", "job-2"] })
    );
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.isProcessing).toBe(false);
    expect(data.sync.progressPct).toBe(100);
    expect(data.sync.failedJobs).toBe(1);
    expect(data.categorization.phase).toBe("done");
  });

  it("stops processing when categorization retries are exhausted", async () => {
    prisma.syncJob.findMany.mockResolvedValue([
      {
        id: "job-1",
        userId: "user-1",
        status: "SUCCESS",
        step: "categorization-enqueued",
        progressPct: 100,
        message: "Sync completed with warnings",
        meta: {
          categorizationTotal: 10,
          categorizationFailureReason: "retries_exhausted",
        },
        updatedAt: new Date("2026-02-09T12:00:00.000Z"),
      },
    ]);
    prisma.unifiedTransactions.groupBy.mockResolvedValueOnce([
      { userId: "user-1", _count: { _all: 6 } },
    ]);

    const response = await POST(
      buildRequest({ runId: "run-3", jobIds: ["job-1"] })
    );
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.isProcessing).toBe(false);
    expect(data.categorization.phase).toBe("done");
    expect(data.categorization.remaining).toBe(6);
    expect(data.categorization.progressPct).toBe(100);
  });
});
