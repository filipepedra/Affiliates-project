jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));
const { auth } = jest.requireMock("@clerk/nextjs/server");

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@/lib/cron-sync", () => ({
  enqueueDailyOpenFinanceSync: jest.fn(),
  markStaleSyncJobs: jest.fn(),
  syncUnifiedTransactionsForUsers: jest.fn(),
}));
const {
  enqueueDailyOpenFinanceSync,
  markStaleSyncJobs,
  syncUnifiedTransactionsForUsers,
} = jest.requireMock("@/lib/cron-sync");

jest.mock("@/lib/telemetry/sync-errors", () => ({
  SyncTelemetry: {
    captureStepError: jest.fn(),
  },
}));

import { POST } from "./route";

describe("POST /api/cron/sync-open-finance-manual", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    auth.mockResolvedValue({ userId: "clerk-admin" });
    prisma.user.findUnique.mockResolvedValue({
      id: "admin-id",
      name: "Admin",
      accessLevel: "ADMIN",
    });
    prisma.user.findMany.mockResolvedValue([
      { id: "user-1" },
      { id: "user-2" },
    ]);
    markStaleSyncJobs.mockResolvedValue({ updated: 0 });
    enqueueDailyOpenFinanceSync.mockResolvedValue({
      status: "completed",
      duration: "100ms",
      message: "Jobs enqueued",
      results: [
        { userId: "user-1", userName: "User 1", success: true, jobId: "job-1" },
        { userId: "user-2", userName: "User 2", success: true, jobId: "job-2" },
      ],
      usersWithNewTransactions: [],
    });
    syncUnifiedTransactionsForUsers.mockResolvedValue({
      usersProcessed: 2,
      totalTransactions: 10,
      newTransactionsInserted: 10,
      categorizedCount: 0,
      categorizationQueued: 2,
      usersFailed: 0,
      errors: [],
    });
  });

  it("returns 401 for unauthenticated users", async () => {
    auth.mockResolvedValue({ userId: null });

    const response = await POST();

    expect(response.status).toBe(401);
  });

  it("returns runId, jobIds and usersTotal in successful response", async () => {
    const response = await POST();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(typeof data.runId).toBe("string");
    expect(data.jobIds).toEqual(["job-1", "job-2"]);
    expect(data.usersTotal).toBe(2);
    expect(data.type).toBe("manual");
    expect(data.triggeredBy).toBe("clerk-admin");
  });
});
