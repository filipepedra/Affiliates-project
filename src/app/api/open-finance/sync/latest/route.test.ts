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
      findFirst: jest.fn(),
    },
    unifiedTransactions: {
      count: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

import { GET } from "./route";

describe("GET /api/open-finance/sync/latest", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    auth.mockResolvedValue({ userId: "clerk-1" });
    prisma.user.findUnique.mockResolvedValue({ id: "user-1" });
    prisma.unifiedTransactions.count.mockResolvedValue(0);
  });

  it("returns 401 when unauthenticated", async () => {
    auth.mockResolvedValue(null);

    const response = await GET();

    expect(response.status).toBe(401);
  });

  it("returns 404 when user is missing", async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    const response = await GET();

    expect(response.status).toBe(404);
  });

  it("returns latest job for the current user", async () => {
    prisma.syncJob.findFirst.mockResolvedValue({
      id: "job-1",
      status: "RUNNING",
      step: "accounts-details",
      progressPct: 40,
      createdAt: new Date("2026-01-15T14:30:00.000Z"),
      updatedAt: new Date("2026-01-15T14:35:00.000Z"),
      finishedAt: null,
      error: null,
      message: null,
    });

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(prisma.syncJob.findFirst).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      orderBy: { createdAt: "desc" },
    });
    expect(data).toEqual({
      job: {
        jobId: "job-1",
        status: "RUNNING",
        step: "accounts-details",
        progressPct: 20,
        createdAt: new Date("2026-01-15T14:30:00.000Z"),
        updatedAt: new Date("2026-01-15T14:35:00.000Z"),
        finishedAt: null,
        error: null,
        message: null,
        categorizationPhase: null,
      },
    });
  });

  it("projects RUNNING while categorization is still pending", async () => {
    prisma.syncJob.findFirst.mockResolvedValue({
      id: "job-2",
      status: "SUCCESS",
      step: "categorization-enqueued",
      progressPct: 100,
      meta: { categorizationTotal: 20 },
      createdAt: new Date("2026-01-15T14:30:00.000Z"),
      updatedAt: new Date("2026-01-15T14:35:00.000Z"),
      finishedAt: new Date("2026-01-15T14:35:00.000Z"),
      error: null,
      message: "Sync completed",
    });
    prisma.unifiedTransactions.count.mockResolvedValue(5);

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.job.status).toBe("RUNNING");
    expect(data.job.step).toBe("categorization-enqueued");
    expect(data.job.progressPct).toBe(90);
    expect(data.job.message).toBe("Analisando transações...");
    expect(data.job.categorizationPhase).toBe("analyzing");
  });

  it("keeps SUCCESS when categorization queue is empty", async () => {
    prisma.syncJob.findFirst.mockResolvedValue({
      id: "job-3",
      status: "SUCCESS",
      step: "categorization-enqueued",
      progressPct: 100,
      meta: { categorizationTotal: 7 },
      createdAt: new Date("2026-01-15T14:30:00.000Z"),
      updatedAt: new Date("2026-01-15T14:35:00.000Z"),
      finishedAt: new Date("2026-01-15T14:35:00.000Z"),
      error: null,
      message: "Sync completed",
    });
    prisma.unifiedTransactions.count.mockResolvedValue(0);

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.job.status).toBe("SUCCESS");
    expect(data.job.progressPct).toBe(100);
    expect(data.job.message).toBe("Sync completed");
    expect(data.job.categorizationPhase).toBeNull();
  });

  it("keeps SUCCESS when categorization retries are exhausted", async () => {
    prisma.syncJob.findFirst.mockResolvedValue({
      id: "job-4",
      status: "SUCCESS",
      step: "categorization-enqueued",
      progressPct: 100,
      meta: {
        categorizationTotal: 20,
        categorizationRetriesExhausted: true,
      },
      createdAt: new Date("2026-01-15T14:30:00.000Z"),
      updatedAt: new Date("2026-01-15T14:35:00.000Z"),
      finishedAt: new Date("2026-01-15T14:35:00.000Z"),
      error: null,
      message: "Sync completed",
    });
    prisma.unifiedTransactions.count.mockResolvedValue(5);

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.job.status).toBe("SUCCESS");
    expect(data.job.progressPct).toBe(100);
    expect(data.job.message).toBe("Sync completed");
    expect(data.job.categorizationPhase).toBeNull();
  });
});
