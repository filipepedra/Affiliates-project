import { SyncTrigger } from "@prisma/client";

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
      count: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@/open-finance/enqueue-sync-job", () => ({
  enqueueSyncJob: jest.fn(),
}));
const { enqueueSyncJob } = jest.requireMock("@/open-finance/enqueue-sync-job");

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

import { POST } from "./route";

describe("POST /api/open-finance/sync", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    auth.mockResolvedValue({ userId: "clerk-1" });
    prisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      cpf: "123.456.789-00",
    });
    prisma.syncJob.count.mockResolvedValue(0);
  });

  it("returns 201 when helper enqueues and defaults mode to AUTO", async () => {
    enqueueSyncJob.mockResolvedValue({
      jobId: "job-1",
      status: "PENDING",
      enqueued: true,
    });

    const response = await POST();
    const data = await response.json();

    expect(enqueueSyncJob).toHaveBeenCalledWith({
      userId: "user-1",
      trigger: SyncTrigger.CLIENT,
    });
    expect(response.status).toBe(201);
    expect(data).toEqual({ jobId: "job-1", status: "PENDING" });
  });

  it("returns 200 when helper reuses pending job", async () => {
    enqueueSyncJob.mockResolvedValue({
      jobId: "job-2",
      status: "RUNNING",
      enqueued: false,
    });

    const response = await POST();
    const data = await response.json();

    expect(enqueueSyncJob).toHaveBeenCalledWith({
      userId: "user-1",
      trigger: SyncTrigger.CLIENT,
    });
    expect(response.status).toBe(200);
    expect(data).toEqual({ jobId: "job-2", status: "RUNNING" });
  });

  it("returns 503 when helper throws", async () => {
    enqueueSyncJob.mockRejectedValue(new Error("fail"));

    const response = await POST();
    const data = await response.json();

    expect(response.status).toBe(503);
    expect(data.error).toBe("Sincronização indisponível.");
  });

  it("returns 429 when user hits the sync rate limit", async () => {
    prisma.syncJob.count.mockResolvedValue(3);

    const response = await POST();
    const data = await response.json();

    expect(response.status).toBe(429);
    expect(data.error).toBe(
      "Limite de sincronizações atingido. Tente novamente em alguns minutos"
    );
    expect(enqueueSyncJob).not.toHaveBeenCalled();
  });
});
