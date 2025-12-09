import { NextRequest } from "next/server";
import { SyncMode, SyncTrigger } from "@prisma/client";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));
const { auth } = jest.requireMock("@clerk/nextjs/server");

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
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
      cpfNumbers: null,
    });
  });

  function makeRequest(body: Record<string, unknown> = {}) {
    return new NextRequest("http://localhost/api/open-finance/sync", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  it("returns 201 when helper enqueues and defaults mode to AUTO", async () => {
    enqueueSyncJob.mockResolvedValue({ jobId: "job-1", status: "PENDING", enqueued: true });

    const response = await POST(makeRequest());
    const data = await response.json();

    expect(enqueueSyncJob).toHaveBeenCalledWith({
      userId: "user-1",
      mode: SyncMode.AUTO,
      trigger: SyncTrigger.CLIENT,
    });
    expect(response.status).toBe(201);
    expect(data).toEqual({ jobId: "job-1", status: "PENDING" });
  });

  it("returns 200 when helper reuses pending job", async () => {
    enqueueSyncJob.mockResolvedValue({ jobId: "job-2", status: "RUNNING", enqueued: false });

    const response = await POST(makeRequest({ mode: SyncMode.INCREMENTAL }));
    const data = await response.json();

    expect(enqueueSyncJob).toHaveBeenCalledWith({
      userId: "user-1",
      mode: SyncMode.INCREMENTAL,
      trigger: SyncTrigger.CLIENT,
    });
    expect(response.status).toBe(200);
    expect(data).toEqual({ jobId: "job-2", status: "RUNNING" });
  });

  it("returns 503 when helper throws", async () => {
    enqueueSyncJob.mockRejectedValue(new Error("fail"));

    const response = await POST(makeRequest());
    const data = await response.json();

    expect(response.status).toBe(503);
    expect(data.error).toBe("Sync unavailable");
  });
});
