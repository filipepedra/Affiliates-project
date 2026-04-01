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

  it("keeps RUNNING while categorization has pending transactions", async () => {
    prisma.syncJob.findUnique.mockResolvedValue({
      id: "job-2",
      userId: "user-1",
      status: "RUNNING",
      step: "categorization-enqueued",
      progressPct: 99,
      meta: { categorizationTotal: 20 },
      error: null,
      message: "Categorizando transações...",
      startedAt: new Date("2026-01-15T14:20:00.000Z"),
      finishedAt: null,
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

  it("keeps SUCCESS terminal even with pending categorization", async () => {
    prisma.syncJob.findUnique.mockResolvedValue({
      id: "job-4",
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
      params: { jobId: "job-4" },
    });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.status).toBe("SUCCESS");
    expect(data.progressPct).toBe(100);
    expect(data.message).toBe("Sync completed");
    expect(data.categorizationPhase).toBeNull();
  });

  it("does not expose refresh failed consent IDs in sanitized meta", async () => {
    prisma.syncJob.findUnique.mockResolvedValue({
      id: "job-5",
      userId: "user-1",
      status: "RUNNING",
      step: "resources",
      progressPct: 30,
      meta: {
        resourcesRefreshFailedCount: 2,
        resourcesReauthorizationRequiredCount: 1,
        resourcesRefreshFailedConsentIdsSample: ["consent-a", "consent-b"],
      },
      error: null,
      message: "Sync in progress",
      startedAt: new Date("2026-01-15T14:20:00.000Z"),
      finishedAt: null,
    });
    prisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      clerkId: "clerk-1",
    });

    const response = await GET(new Request("http://localhost"), {
      params: { jobId: "job-5" },
    });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.meta.resourcesRefreshFailedCount).toBe(2);
    expect(data.meta.resourcesReauthorizationRequiredCount).toBe(1);
    expect(data.meta.resourcesRefreshFailedConsentIdsSample).toBeUndefined();
  });

  it("exposes safe syncFailureReason while hiding degraded consent sample IDs", async () => {
    prisma.syncJob.findUnique.mockResolvedValue({
      id: "job-6",
      userId: "user-1",
      status: "ERROR",
      step: "categorization-enqueued",
      progressPct: 100,
      meta: {
        syncFailureReason: "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES",
        degradedAuthorisedZeroResourcesDetectedAt: "2026-01-20T10:00:00.000Z",
        degradedAuthorisedZeroResourcesConsentIdsSample: ["consent-a"],
      },
      error:
        "Não encontramos contas ou cartões disponíveis nos consentimentos autorizados. Reconecte sua instituição e tente sincronizar novamente.",
      message:
        "Não encontramos contas ou cartões disponíveis nos consentimentos autorizados. Reconecte sua instituição e tente sincronizar novamente.",
      startedAt: new Date("2026-01-20T09:50:00.000Z"),
      finishedAt: new Date("2026-01-20T10:00:00.000Z"),
    });
    prisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      clerkId: "clerk-1",
    });

    const response = await GET(new Request("http://localhost"), {
      params: { jobId: "job-6" },
    });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.meta.syncFailureReason).toBe(
      "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES"
    );
    expect(data.meta.degradedAuthorisedZeroResourcesDetectedAt).toBe(
      "2026-01-20T10:00:00.000Z"
    );
    expect(
      data.meta.degradedAuthorisedZeroResourcesConsentIdsSample
    ).toBeUndefined();
  });
});
