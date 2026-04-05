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
      findFirst: jest.fn(),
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
    prisma.user.findFirst.mockResolvedValue({
      id: "user-1",
      clerkId: "clerk-1",
    });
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
    prisma.user.findFirst.mockResolvedValue(null);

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
    const updatedAt = new Date("2026-01-15T14:34:00.000Z");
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
      updatedAt,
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
    expect(new Date(data.updatedAt).toISOString()).toBe(
      updatedAt.toISOString()
    );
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

  it("returns a safe reconnect error for browser clients", async () => {
    prisma.syncJob.findUnique.mockResolvedValue({
      id: "job-6",
      userId: "user-1",
      status: "ERROR",
      step: "resources",
      progressPct: 30,
      meta: {
        resourcesReauthorizationRequiredCount: 1,
      },
      error: "Resource refresh failed for consent(s): consent-123",
      message:
        "Step resources failed: Resource refresh failed for consent(s): consent-123",
      startedAt: new Date("2026-01-15T14:20:00.000Z"),
      finishedAt: new Date("2026-01-15T14:25:00.000Z"),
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
    expect(data.message).toBe(
      "Sua conexão expirou. Reconecte a instituição para continuar a sincronização."
    );
    expect(data.error).toBe(
      "Sua conexão expirou. Reconecte a instituição para continuar a sincronização."
    );
  });

  it("returns degraded zero-resource safe meta and hides internal fields", async () => {
    prisma.syncJob.findUnique.mockResolvedValue({
      id: "job-6b",
      userId: "user-1",
      status: "ERROR",
      step: "resources",
      progressPct: 30,
      meta: {
        syncFailureReason: "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES",
        degradedAuthorisedZeroResourcesDetected: true,
        degradedAuthorisedZeroResourcesDetectedAt: "2026-04-03T10:00:00.000Z",
        degradedAuthorisedZeroResourcesConsentsCount: 1,
        degradedAuthorisedZeroResourcesResourcesAvailableAccounts: 0,
        degradedAuthorisedZeroResourcesResourcesAvailableCards: 0,
        degradedAuthorisedZeroResourcesAccountsTotalForWork: 0,
        degradedAuthorisedZeroResourcesCreditCardsTotalForWork: 0,
        degradedAuthorisedZeroResourcesConsentIdsSample: ["consent-123"],
      },
      error: "raw provider detail",
      message: "Step resources failed: raw provider detail",
      startedAt: new Date("2026-01-15T14:20:00.000Z"),
      finishedAt: new Date("2026-01-15T14:25:00.000Z"),
    });
    prisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      clerkId: "clerk-1",
    });

    const response = await GET(new Request("http://localhost"), {
      params: { jobId: "job-6b" },
    });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.message).toBe(
      "Não encontramos contas ou cartões disponíveis nos consentimentos autorizados. Reconecte sua instituição e tente sincronizar novamente."
    );
    expect(data.error).toBe(
      "Não encontramos contas ou cartões disponíveis nos consentimentos autorizados. Reconecte sua instituição e tente sincronizar novamente."
    );
    expect(data.meta).toEqual(
      expect.objectContaining({
        failureCode: "AUTHORIZED_CONSENT_ZERO_RESOURCES",
        syncFailureReason: "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES",
        degradedAuthorisedZeroResourcesDetectedAt: "2026-04-03T10:00:00.000Z",
        degradedAuthorisedZeroResourcesConsentsCount: 1,
        degradedAuthorisedZeroResourcesResourcesAvailableAccounts: 0,
        degradedAuthorisedZeroResourcesResourcesAvailableCards: 0,
        degradedAuthorisedZeroResourcesAccountsTotalForWork: 0,
        degradedAuthorisedZeroResourcesCreditCardsTotalForWork: 0,
      })
    );
    expect(data.meta.degradedAuthorisedZeroResourcesDetected).toBeUndefined();
    expect(
      data.meta.degradedAuthorisedZeroResourcesConsentIdsSample
    ).toBeUndefined();
  });

  it("returns a generic safe error for non-reauthorization failures", async () => {
    prisma.syncJob.findUnique.mockResolvedValue({
      id: "job-7",
      userId: "user-1",
      status: "ERROR",
      step: "unified",
      progressPct: 60,
      meta: {
        stepStatus: {
          unified: "failed",
        },
      },
      error: "provider payload leaked",
      message: "Step unified failed: provider payload leaked",
      startedAt: new Date("2026-01-15T14:20:00.000Z"),
      finishedAt: new Date("2026-01-15T14:25:00.000Z"),
    });
    prisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      clerkId: "clerk-1",
    });

    const response = await GET(new Request("http://localhost"), {
      params: { jobId: "job-7" },
    });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.message).toBe("Não foi possível concluir a sincronização.");
    expect(data.error).toBe("Não foi possível concluir a sincronização.");
  });
});
