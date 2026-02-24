import { POST } from "./route";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));
const { auth } = jest.requireMock("@clerk/nextjs/server");

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
    },
    resource: {
      findMany: jest.fn(),
    },
    consent: {
      findUnique: jest.fn(),
    },
    account: {
      upsert: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@/open-finance/api", () => ({
  accountsApi: {
    getAllAccounts: jest.fn(),
    getAccountById: jest.fn(),
    getBalance: jest.fn(),
  },
}));
const { accountsApi } = jest.requireMock("@/open-finance/api");

jest.mock("@/open-finance/sync-steps", () => ({
  syncResourcesInventoryForConsents: jest.fn(),
}));
const { syncResourcesInventoryForConsents } = jest.requireMock(
  "@/open-finance/sync-steps"
);

jest.mock("@/lib/serializers/account", () => ({
  serializeAccount: jest.fn((account: unknown) => account),
}));

describe("POST /api/accounts", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    auth.mockResolvedValue({ userId: "clerk-1" });
    prisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      name: "User",
    });
    prisma.resource.findMany.mockResolvedValue([]);
    prisma.consent.findUnique.mockResolvedValue({
      consentId: "consent-1",
      userId: "user-1",
    });
    syncResourcesInventoryForConsents.mockResolvedValue({
      byConsent: new Map([
        [
          "consent-1",
          [
            {
              consentId: "consent-1",
              resourceId: "acc-1",
              type: "ACCOUNT",
              status: "AVAILABLE",
            },
            {
              consentId: "consent-1",
              resourceId: "acc-2",
              type: "ACCOUNT",
              status: "UNAVAILABLE",
            },
          ],
        ],
      ]),
      hadRefreshFailures: false,
      refreshFailedConsentIds: [],
    });
    accountsApi.getAccountById.mockResolvedValue({
      type: "CONTA",
      compeCode: "001",
      number: "123",
      checkDigit: "0",
      branchCode: "0001",
      subtype: "CONTA_DEPOSITO_A_VISTA",
      currency: "BRL",
    });
    accountsApi.getBalance.mockResolvedValue({
      availableAmount: { amount: "100", currency: "BRL" },
      blockedAmount: { amount: "0", currency: "BRL" },
      automaticallyInvestedAmount: { amount: "0", currency: "BRL" },
      updateDateTime: "2026-02-20T10:00:00Z",
    });
    prisma.account.upsert.mockResolvedValue({
      accountId: "acc-1",
      consentId: "consent-1",
      brandName: null,
      consent: {
        organizationName: "Banco Teste",
        organizationLogo: "logo",
      },
    });
  });

  it("syncs using resources + per-ID endpoints without listing calls", async () => {
    const request = new Request("http://localhost/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ consentId: "consent-1" }),
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.updatedCount).toBe(1);
    expect(syncResourcesInventoryForConsents).toHaveBeenCalledWith([
      "consent-1",
    ]);
    expect(accountsApi.getAllAccounts).not.toHaveBeenCalled();
    expect(accountsApi.getAccountById).toHaveBeenCalledWith(
      "consent-1",
      "acc-1"
    );
    expect(prisma.account.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          brandName: null,
          companyCnpj: null,
          detailsSyncedAt: expect.any(Date),
        }),
        update: expect.objectContaining({
          detailsSyncedAt: expect.any(Date),
        }),
      })
    );
  });

  it("returns 503 when resource refresh fails and no account resources are available", async () => {
    syncResourcesInventoryForConsents.mockResolvedValueOnce({
      byConsent: new Map([["consent-1", []]]),
      hadRefreshFailures: true,
      refreshFailedConsentIds: ["consent-1"],
    });

    const request = new Request("http://localhost/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ consentId: "consent-1" }),
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(503);
    expect(payload.message).toContain("Não foi possível atualizar os recursos");
    expect(accountsApi.getAccountById).not.toHaveBeenCalled();
  });

  it("continues syncing when refresh fails but persisted resources exist", async () => {
    syncResourcesInventoryForConsents.mockResolvedValueOnce({
      byConsent: new Map([
        [
          "consent-1",
          [
            {
              consentId: "consent-1",
              resourceId: "acc-1",
              type: "ACCOUNT",
              status: "AVAILABLE",
            },
          ],
        ],
      ]),
      hadRefreshFailures: true,
      refreshFailedConsentIds: ["consent-1"],
    });

    const request = new Request("http://localhost/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ consentId: "consent-1" }),
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.updatedCount).toBe(1);
    expect(accountsApi.getAccountById).toHaveBeenCalledWith(
      "consent-1",
      "acc-1"
    );
  });

  it("returns 404 when consent does not belong to authenticated user", async () => {
    prisma.consent.findUnique.mockResolvedValueOnce(null);

    const request = new Request("http://localhost/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ consentId: "consent-1" }),
    });

    const response = await POST(request);

    expect(response.status).toBe(404);
    expect(syncResourcesInventoryForConsents).not.toHaveBeenCalled();
    expect(accountsApi.getAccountById).not.toHaveBeenCalled();
  });

  it("counts incomplete account details as failed update", async () => {
    accountsApi.getAccountById.mockResolvedValueOnce({
      type: "CONTA",
      number: "123",
      checkDigit: "0",
      branchCode: "0001",
    });

    const request = new Request("http://localhost/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ consentId: "consent-1" }),
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.updatedCount).toBe(0);
    expect(payload.failedToUpdateCount).toBe(1);
    expect(prisma.account.upsert).not.toHaveBeenCalled();
  });
});
