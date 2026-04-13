import { SyncJobStatus } from "@prisma/client";

jest.mock("@/lib/auth-helpers", () => ({
  requireUser: jest.fn(),
}));
const { requireUser } = jest.requireMock("@/lib/auth-helpers");

jest.mock("@/lib/prisma", () => ({
  prisma: {
    consent: {
      findMany: jest.fn(),
      upsert: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@/open-finance/api", () => ({
  getConsentList: jest.fn(),
}));
const { getConsentList } = jest.requireMock("@/open-finance/api");

jest.mock("@/open-finance/enqueue-sync-job", () => ({
  enqueueSyncJob: jest.fn(),
}));
const { enqueueSyncJob } = jest.requireMock("@/open-finance/enqueue-sync-job");

jest.mock("@/open-finance/consent-replay", () => ({
  requestConsentReplayOnActiveJob: jest.fn(),
}));
const { requestConsentReplayOnActiveJob } = jest.requireMock(
  "@/open-finance/consent-replay"
);

jest.mock("@/lib/serializers", () => ({
  serializeConsent: jest.fn(
    (consent: { consentId: string; status: string }) => ({
      id: consent.consentId,
      consentId: consent.consentId,
      status: consent.status,
      statusUpdatedAt: new Date("2026-01-01T10:00:00.000Z"),
    })
  ),
}));

jest.mock("@/open-finance/helper", () => ({
  logOpenFinanceError: jest.fn(),
}));

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));
const Sentry = jest.requireMock("@sentry/nextjs");

import { POST } from "./route";

function buildApiConsent({ id, status }: { id: string; status: string }) {
  return {
    id,
    consentId: `urn:${id}`,
    status,
    statusUpdateDateTime: "2026-01-01T10:00:00.000Z",
    permissions: ["ACCOUNTS_READ"],
    creationDateTime: "2026-01-01T10:00:00.000Z",
    expirationDateTime: null,
    loggedUser: {
      document: {
        identification: "12345678900",
        rel: "CPF",
      },
    },
    kind: "PERSONAL",
    brandId: "brand-1",
    clientId: "client-1",
    organizationName: "Bank",
    organizationLogo: "https://example.com/logo.png",
    consentTerm: 12,
    consentTermUnit: "MONTHS",
  };
}

describe("POST /api/consents", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    requireUser.mockResolvedValue({
      user: {
        id: "user-1",
        cpf: "12345678900",
        email: "user@test.com",
        name: "User",
      },
      channel: "web_session",
    });
    prisma.consent.findMany.mockResolvedValue([]);
    prisma.consent.upsert.mockImplementation(
      async ({
        where,
        update,
      }: {
        where: { consentId: string };
        update: { status: string };
      }) => ({
        consentId: where.consentId,
        status: update.status,
      })
    );
    requestConsentReplayOnActiveJob.mockResolvedValue(true);
  });

  it("enqueues sync when a consent transitions to AUTHORISED", async () => {
    getConsentList.mockResolvedValue([
      buildApiConsent({ id: "consent-1", status: "AUTHORISED" }),
    ]);
    prisma.consent.findMany.mockResolvedValue([
      { consentId: "consent-1", status: "REVOKED" },
    ]);
    enqueueSyncJob.mockResolvedValue({
      jobId: "job-1",
      status: SyncJobStatus.PENDING,
      enqueued: true,
    });

    const response = await POST(
      new Request("http://localhost/api/consents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.updatedCount).toBe(1);
    expect(requireUser).toHaveBeenCalledWith({
      request: expect.any(Request),
      routeGroup: "consents",
    });
    expect(enqueueSyncJob).toHaveBeenCalledWith({
      userId: "user-1",
      trigger: "CLIENT",
    });
    expect(requestConsentReplayOnActiveJob).not.toHaveBeenCalled();
  });

  it("does not enqueue when statuses are unchanged", async () => {
    getConsentList.mockResolvedValue([
      buildApiConsent({ id: "consent-1", status: "AUTHORISED" }),
    ]);
    prisma.consent.findMany.mockResolvedValue([
      { consentId: "consent-1", status: "AUTHORISED" },
    ]);

    const response = await POST(
      new Request("http://localhost/api/consents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );

    expect(response.status).toBe(200);
    expect(enqueueSyncJob).not.toHaveBeenCalled();
  });

  it("marks replay flag when enqueue reuses a RUNNING job", async () => {
    getConsentList.mockResolvedValue([
      buildApiConsent({ id: "consent-1", status: "AUTHORISED" }),
    ]);
    prisma.consent.findMany.mockResolvedValue([
      { consentId: "consent-1", status: "AWAITING_AUTHORISATION" },
    ]);
    enqueueSyncJob.mockResolvedValue({
      jobId: "job-running",
      status: SyncJobStatus.RUNNING,
      enqueued: false,
    });

    const response = await POST(
      new Request("http://localhost/api/consents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );

    expect(response.status).toBe(200);
    expect(requestConsentReplayOnActiveJob).toHaveBeenCalledWith({
      jobId: "job-running",
      userId: "user-1",
      transitionCount: 1,
      consentIdsSample: ["consent-1"],
    });
  });

  it("handles multiple newly authorised consents with a single sync request", async () => {
    getConsentList.mockResolvedValue([
      buildApiConsent({ id: "consent-1", status: "AUTHORISED" }),
      buildApiConsent({ id: "consent-2", status: "AUTHORISED" }),
    ]);
    prisma.consent.findMany.mockResolvedValue([
      { consentId: "consent-1", status: "AWAITING_AUTHORISATION" },
      { consentId: "consent-2", status: "REVOKED" },
    ]);
    enqueueSyncJob.mockResolvedValue({
      jobId: "job-2",
      status: SyncJobStatus.PENDING,
      enqueued: true,
    });

    const response = await POST(
      new Request("http://localhost/api/consents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );

    expect(response.status).toBe(200);
    expect(enqueueSyncJob).toHaveBeenCalledTimes(1);
  });

  it("keeps success response even if enqueue fails", async () => {
    getConsentList.mockResolvedValue([
      buildApiConsent({ id: "consent-1", status: "AUTHORISED" }),
    ]);
    prisma.consent.findMany.mockResolvedValue([
      { consentId: "consent-1", status: "REVOKED" },
    ]);
    enqueueSyncJob.mockRejectedValue(new Error("enqueue unavailable"));

    const response = await POST(
      new Request("http://localhost/api/consents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.message).toBe("Consents synced successfully");
    expect(data.updatedCount).toBe(1);
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        extra: expect.not.objectContaining({
          consentIdsSample: expect.anything(),
        }),
      })
    );
  });

  it("keeps success response when previous consent statuses cannot be fetched", async () => {
    getConsentList.mockResolvedValue([
      buildApiConsent({ id: "consent-1", status: "AUTHORISED" }),
    ]);
    prisma.consent.findMany.mockRejectedValue(new Error("db unavailable"));

    const response = await POST(
      new Request("http://localhost/api/consents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.updatedCount).toBe(1);
    expect(enqueueSyncJob).not.toHaveBeenCalled();
    expect(requestConsentReplayOnActiveJob).not.toHaveBeenCalled();
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          stage: "consents-pre-sync-check",
        }),
      })
    );
  });

  it("preserves auth and validation behavior", async () => {
    requireUser.mockResolvedValueOnce({
      error: new Response("Não autorizado", { status: 401 }),
    });
    const unauthorized = await POST(
      new Request("http://localhost/api/consents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );
    expect(unauthorized.status).toBe(401);

    const invalidBody = await POST(
      new Request("http://localhost/api/consents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{",
      })
    );
    expect(invalidBody.status).toBe(400);
  });

  it("returns 400 when authenticated user cpf is invalid", async () => {
    requireUser.mockResolvedValueOnce({
      user: {
        id: "user-1",
        cpf: "123",
        email: "user@test.com",
        name: "User",
      },
      channel: "mobile_bearer",
    });

    const response = await POST(
      new Request("http://localhost/api/consents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );

    expect(response.status).toBe(400);
    expect(getConsentList).not.toHaveBeenCalled();
  });

  it("accepts mobile bearer auth channel with same success payload family", async () => {
    requireUser.mockResolvedValueOnce({
      user: {
        id: "user-1",
        cpf: "12345678900",
        email: "user@test.com",
        name: "User",
      },
      channel: "mobile_bearer",
    });
    getConsentList.mockResolvedValue([
      buildApiConsent({ id: "consent-1", status: "AUTHORISED" }),
    ]);
    enqueueSyncJob.mockResolvedValue({
      jobId: "job-mobile",
      status: SyncJobStatus.PENDING,
      enqueued: true,
    });

    const response = await POST(
      new Request("http://localhost/api/consents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual(
      expect.objectContaining({
        message: "Consents synced successfully",
        updatedCount: 1,
      })
    );
  });
});
