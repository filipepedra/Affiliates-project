import { GET, POST } from "./route";

jest.mock("@/lib/auth-helpers", () => ({
  requireUser: jest.fn(),
}));
const { requireUser } = jest.requireMock("@/lib/auth-helpers");

jest.mock("@/lib/prisma", () => ({
  prisma: {
    resource: {
      findMany: jest.fn(),
    },
    consent: {
      findUnique: jest.fn(),
    },
    account: {
      upsert: jest.fn(),
    },
    userAccountAccess: {
      findMany: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@/lib/user-account-access", () => ({
  upsertUserAccountAccessByRecency: jest.fn(),
}));
const { upsertUserAccountAccessByRecency } = jest.requireMock(
  "@/lib/user-account-access"
);

jest.mock("@/open-finance/api", () => ({
  accountsApi: {
    getAllAccounts: jest.fn(),
    getAccountById: jest.fn(),
    getBalance: jest.fn(),
  },
}));
const { accountsApi } = jest.requireMock("@/open-finance/api");

jest.mock("@/open-finance/resources-inventory", () => ({
  getAvailableResourceIdsForConsent: jest.fn(),
}));
const { getAvailableResourceIdsForConsent } = jest.requireMock(
  "@/open-finance/resources-inventory"
);

jest.mock("@/lib/telemetry/sync-errors", () => ({
  SyncTelemetry: {
    captureStepError: jest.fn(),
  },
}));
const { SyncTelemetry } = jest.requireMock("@/lib/telemetry/sync-errors");

jest.mock("@/lib/serializers/account", () => ({
  serializeAccount: jest.fn((account: unknown) => account),
}));

describe("POST /api/accounts", () => {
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
    prisma.consent.findUnique.mockResolvedValue({
      consentId: "consent-1",
      userId: "user-1",
      brandId: "brand-1",
    });
    getAvailableResourceIdsForConsent.mockResolvedValue({
      resourceIds: ["acc-1"],
      hadRefreshFailures: false,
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
      id: "account-db-1",
      accountId: "acc-1",
      brandName: null,
    });
    upsertUserAccountAccessByRecency.mockResolvedValue({
      consentId: "consent-1",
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
    expect(requireUser).toHaveBeenCalledWith({
      request,
      routeGroup: "accounts",
    });
    expect(getAvailableResourceIdsForConsent).toHaveBeenCalledWith({
      consentId: "consent-1",
      resourceType: "ACCOUNT",
    });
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
    getAvailableResourceIdsForConsent.mockResolvedValueOnce({
      resourceIds: [],
      hadRefreshFailures: true,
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
    getAvailableResourceIdsForConsent.mockResolvedValueOnce({
      resourceIds: ["acc-1"],
      hadRefreshFailures: true,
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

  it("skips account sync when consent brandId is missing", async () => {
    prisma.consent.findUnique.mockResolvedValueOnce({
      consentId: "consent-1",
      userId: "user-1",
      brandId: null,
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
    expect(SyncTelemetry.captureStepError).toHaveBeenCalledWith(
      "POST /api/accounts.missingBrandId",
      expect.any(Error),
      { userId: "user-1", consentId: "consent-1" },
      "warning"
    );
    expect(accountsApi.getAccountById).not.toHaveBeenCalled();
    expect(accountsApi.getBalance).not.toHaveBeenCalled();
    expect(prisma.account.upsert).not.toHaveBeenCalled();
    expect(upsertUserAccountAccessByRecency).not.toHaveBeenCalled();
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
    expect(getAvailableResourceIdsForConsent).not.toHaveBeenCalled();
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

    const request = new Request("http://localhost/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ consentId: "consent-1" }),
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual(
      expect.objectContaining({
        message: "Accounts synced successfully",
        updatedCount: 1,
      })
    );
  });

  it("returns auth helper error for invalid credentials", async () => {
    requireUser.mockResolvedValueOnce({
      error: new Response("Não autorizado", { status: 401 }),
    });
    const request = new Request("http://localhost/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ consentId: "consent-1" }),
    });

    const response = await POST(request);

    expect(response.status).toBe(401);
    expect(getAvailableResourceIdsForConsent).not.toHaveBeenCalled();
  });

  it("GET returns accounts through user access links and preserves user consent fields", async () => {
    prisma.userAccountAccess.findMany.mockResolvedValue([
      {
        accountId: "acc-1",
        consentId: "consent-user-1",
        account: {
          id: "db-1",
          accountId: "acc-1",
          brandName: null,
          type: "CONTA",
          compeCode: "001",
          availableAmount: 100,
          blockedAmount: 0,
          automaticallyInvestedAmount: 0,
          availableAmountCurrency: "BRL",
          balanceUpdateDateTime: null,
          branchCode: "0001",
          number: "123",
          checkDigit: "0",
          lastTransactionUpdate: null,
          lastTransactionSync: null,
        },
        consent: {
          organizationName: "Banco do Usuario",
          organizationLogo: "logo",
        },
      },
    ]);

    const response = await GET(new Request("http://localhost/api/accounts"));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(prisma.userAccountAccess.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: "user-1",
          consent: { status: "AUTHORISED" },
        }),
      })
    );
    expect(payload[0]).toEqual(
      expect.objectContaining({
        accountId: "acc-1",
        consentId: "consent-user-1",
        consent: {
          organizationName: "Banco do Usuario",
          organizationLogo: "logo",
        },
      })
    );
  });

  it("GET returns same global account for two users with caller-specific consent metadata", async () => {
    requireUser
      .mockResolvedValueOnce({
        user: {
          id: "user-1",
          cpf: "12345678900",
          email: "user1@test.com",
          name: "User 1",
        },
        channel: "web_session",
      })
      .mockResolvedValueOnce({
        user: {
          id: "user-2",
          cpf: "12345678900",
          email: "user2@test.com",
          name: "User 2",
        },
        channel: "mobile_bearer",
      });
    prisma.userAccountAccess.findMany
      .mockResolvedValueOnce([
        {
          accountId: "acc-shared",
          consentId: "consent-user-1",
          account: {
            id: "db-1",
            accountId: "acc-shared",
            brandName: null,
            type: "CONTA",
            compeCode: "001",
            availableAmount: 100,
            blockedAmount: 0,
            automaticallyInvestedAmount: 0,
            availableAmountCurrency: "BRL",
            balanceUpdateDateTime: null,
            branchCode: "0001",
            number: "123",
            checkDigit: "0",
            lastTransactionUpdate: null,
            lastTransactionSync: null,
          },
          consent: {
            organizationName: "Banco A",
            organizationLogo: "logo-a",
          },
        },
      ])
      .mockResolvedValueOnce([
        {
          accountId: "acc-shared",
          consentId: "consent-user-2",
          account: {
            id: "db-1",
            accountId: "acc-shared",
            brandName: null,
            type: "CONTA",
            compeCode: "001",
            availableAmount: 100,
            blockedAmount: 0,
            automaticallyInvestedAmount: 0,
            availableAmountCurrency: "BRL",
            balanceUpdateDateTime: null,
            branchCode: "0001",
            number: "123",
            checkDigit: "0",
            lastTransactionUpdate: null,
            lastTransactionSync: null,
          },
          consent: {
            organizationName: "Banco B",
            organizationLogo: "logo-b",
          },
        },
      ]);

    const responseA = await GET(new Request("http://localhost/api/accounts"));
    const payloadA = await responseA.json();
    const responseB = await GET(new Request("http://localhost/api/accounts"));
    const payloadB = await responseB.json();

    expect(responseA.status).toBe(200);
    expect(responseB.status).toBe(200);
    expect(payloadA[0].accountId).toBe("acc-shared");
    expect(payloadB[0].accountId).toBe("acc-shared");
    expect(payloadA[0].consentId).toBe("consent-user-1");
    expect(payloadB[0].consentId).toBe("consent-user-2");
  });
});
