jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));
const { auth } = jest.requireMock("@clerk/nextjs/server");

jest.mock("@/lib/prisma", () => ({
  prisma: {
    syncJob: {
      findUnique: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
    },
    unifiedTransactions: {
      count: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

import { GET } from "./route";

describe("GET /api/open-finance/sync/[jobId]", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    auth.mockResolvedValue({ userId: "clerk-1" });
    prisma.unifiedTransactions.count.mockResolvedValue(0);
  });

  it("returns 401 when unauthenticated", async () => {
    auth.mockResolvedValue(null);

    const response = await GET(new Request("http://localhost"), {
      params: { jobId: "job-1" },
    });

    expect(response.status).toBe(401);
  });

  it("returns 404 when job does not exist", async () => {
    prisma.syncJob.findUnique.mockResolvedValue(null);

    const response = await GET(new Request("http://localhost"), {
      params: { jobId: "job-1" },
    });

    expect(response.status).toBe(404);
  });

  it("returns 403 when job does not belong to the user", async () => {
    prisma.syncJob.findUnique.mockResolvedValue({
      id: "job-1",
      userId: "user-2",
    });
    prisma.user.findUnique.mockResolvedValue({
      id: "user-2",
      clerkId: "another-clerk",
    });

    const response = await GET(new Request("http://localhost"), {
      params: { jobId: "job-1" },
    });

    expect(response.status).toBe(403);
  });

  it("projects RUNNING while categorization has pending transactions", async () => {
    prisma.syncJob.findUnique.mockResolvedValue({
      id: "job-2",
      userId: "user-1",
      status: "SUCCESS",
      step: "categorization-enqueued",
      progressPct: 100,
      meta: { categorizationTotal: 20 },
      error: null,
      message: "Sync completed",
      startedAt: new Date("2026-01-15T14:20:00.000Z"),
      finishedAt: new Date("2026-01-15T14:35:00.000Z"),
    });
    prisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      clerkId: "clerk-1",
    });
    prisma.unifiedTransactions.count.mockResolvedValue(4);

    const response = await GET(new Request("http://localhost"), {
      params: { jobId: "job-2" },
    });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.status).toBe("RUNNING");
    expect(data.step).toBe("categorization-enqueued");
    expect(data.progressPct).toBe(91);
    expect(data.message).toBe("Analisando transações...");
    expect(data.categorizationPhase).toBe("analyzing");
  });

  it("keeps SUCCESS at 100% when pending categorization is zero", async () => {
    prisma.syncJob.findUnique.mockResolvedValue({
      id: "job-3",
      userId: "user-1",
      status: "SUCCESS",
      step: "categorization-enqueued",
      progressPct: 100,
      meta: { categorizationTotal: 20 },
      error: null,
      message: "Sync completed",
      startedAt: new Date("2026-01-15T14:20:00.000Z"),
      finishedAt: new Date("2026-01-15T14:35:00.000Z"),
    });
    prisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      clerkId: "clerk-1",
    });
    prisma.unifiedTransactions.count.mockResolvedValue(0);

    const response = await GET(new Request("http://localhost"), {
      params: { jobId: "job-3" },
    });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.status).toBe("SUCCESS");
    expect(data.progressPct).toBe(100);
    expect(data.message).toBe("Sync completed");
    expect(data.categorizationPhase).toBeNull();
  });

  it("keeps SUCCESS when categorization retries are exhausted", async () => {
    prisma.syncJob.findUnique.mockResolvedValue({
      id: "job-4",
      userId: "user-1",
      status: "SUCCESS",
      step: "categorization-enqueued",
      progressPct: 100,
      meta: {
        categorizationTotal: 20,
        categorizationRetriesExhausted: true,
      },
      error: null,
      message: "Sync completed",
      startedAt: new Date("2026-01-15T14:20:00.000Z"),
      finishedAt: new Date("2026-01-15T14:35:00.000Z"),
    });
    prisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      clerkId: "clerk-1",
    });
    prisma.unifiedTransactions.count.mockResolvedValue(4);

    const response = await GET(new Request("http://localhost"), {
      params: { jobId: "job-4" },
    });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.status).toBe("SUCCESS");
    expect(data.progressPct).toBe(100);
    expect(data.message).toBe("Sync completed");
    expect(data.categorizationPhase).toBeNull();
  });
});
