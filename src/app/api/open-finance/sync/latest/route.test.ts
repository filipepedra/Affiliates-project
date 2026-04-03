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

  it("projects progress while RUNNING categorization is still pending", async () => {
    prisma.syncJob.findFirst.mockResolvedValue({
      id: "job-2",
      status: "RUNNING",
      step: "categorization-enqueued",
      progressPct: 99,
      meta: { categorizationTotal: 20 },
      createdAt: new Date("2026-01-15T14:30:00.000Z"),
      updatedAt: new Date("2026-01-15T14:35:00.000Z"),
      finishedAt: null,
      error: null,
      message: "Categorizando transações...",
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

  it("keeps SUCCESS terminal even when pending categorization exists", async () => {
    prisma.syncJob.findFirst.mockResolvedValue({
      id: "job-4",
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
    expect(data.job.status).toBe("SUCCESS");
    expect(data.job.progressPct).toBe(100);
    expect(data.job.message).toBe("Sync completed");
    expect(data.job.categorizationPhase).toBeNull();
  });

  it("returns a safe reconnect error for the latest job payload", async () => {
    prisma.syncJob.findFirst.mockResolvedValue({
      id: "job-5",
      status: "ERROR",
      step: "resources",
      progressPct: 30,
      meta: { resourcesReauthorizationRequiredCount: 1 },
      createdAt: new Date("2026-01-15T14:30:00.000Z"),
      updatedAt: new Date("2026-01-15T14:35:00.000Z"),
      finishedAt: new Date("2026-01-15T14:35:00.000Z"),
      error: "raw resource failure detail",
      message: "Step resources failed: raw resource failure detail",
    });

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.job.error).toBe(
      "Sua conexão expirou. Reconecte a instituição para continuar a sincronização."
    );
    expect(data.job.message).toBe(
      "Sua conexão expirou. Reconecte a instituição para continuar a sincronização."
    );
  });

  it("returns degraded zero-resource reconnect guidance for latest job payload", async () => {
    prisma.syncJob.findFirst.mockResolvedValue({
      id: "job-5b",
      status: "ERROR",
      step: "resources",
      progressPct: 30,
      meta: {
        syncFailureReason: "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES",
        degradedAuthorisedZeroResourcesDetected: true,
        degradedAuthorisedZeroResourcesConsentIdsSample: ["consent-123"],
      },
      createdAt: new Date("2026-01-15T14:30:00.000Z"),
      updatedAt: new Date("2026-01-15T14:35:00.000Z"),
      finishedAt: new Date("2026-01-15T14:35:00.000Z"),
      error: "raw resource failure detail",
      message: "Step resources failed: raw resource failure detail",
    });

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.job.error).toBe(
      "Não encontramos contas ou cartões disponíveis nos consentimentos autorizados. Reconecte sua instituição e tente sincronizar novamente."
    );
    expect(data.job.message).toBe(
      "Não encontramos contas ou cartões disponíveis nos consentimentos autorizados. Reconecte sua instituição e tente sincronizar novamente."
    );
    expect(data.job.meta).toBeUndefined();
  });

  it("returns a generic safe error for non-reauthorization latest failures", async () => {
    prisma.syncJob.findFirst.mockResolvedValue({
      id: "job-6",
      status: "ERROR",
      step: "unified",
      progressPct: 60,
      meta: { stepStatus: { unified: "failed" } },
      createdAt: new Date("2026-01-15T14:30:00.000Z"),
      updatedAt: new Date("2026-01-15T14:35:00.000Z"),
      finishedAt: new Date("2026-01-15T14:35:00.000Z"),
      error: "raw provider detail",
      message: "Step unified failed: raw provider detail",
    });

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.job.error).toBe("Não foi possível concluir a sincronização.");
    expect(data.job.message).toBe("Não foi possível concluir a sincronização.");
  });
});
