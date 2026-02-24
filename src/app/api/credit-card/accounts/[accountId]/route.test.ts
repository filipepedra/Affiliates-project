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
    creditCard: {
      upsert: jest.fn(),
    },
    paymentMethod: {
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@/open-finance/api", () => ({
  creditCardsApi: {
    getAllCreditCards: jest.fn(),
    getCreditCardById: jest.fn(),
  },
}));
const { creditCardsApi } = jest.requireMock("@/open-finance/api");

jest.mock("@/open-finance/sync-steps", () => ({
  syncResourcesInventoryForConsents: jest.fn(),
}));
const { syncResourcesInventoryForConsents } = jest.requireMock(
  "@/open-finance/sync-steps"
);

jest.mock("@/lib/serializers/credit-card", () => ({
  serializeCreditCard: jest.fn((card: unknown) => card),
}));

describe("POST /api/credit-card/accounts/[accountId]", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    auth.mockResolvedValue({ userId: "clerk-1" });
    prisma.user.findUnique.mockResolvedValue({ id: "user-1", name: "User" });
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
              resourceId: "card-1",
              type: "CREDIT_CARD_ACCOUNT",
              status: "AVAILABLE",
            },
          ],
        ],
      ]),
      hadRefreshFailures: false,
      refreshFailedConsentIds: [],
    });
    creditCardsApi.getCreditCardById.mockResolvedValue({
      name: "Card",
      productType: "CREDITO",
      productAdditionalInfo: null,
      creditCardNetwork: "VISA",
      networkAdditionalInfo: null,
      paymentMethod: [],
    });
    prisma.creditCard.upsert.mockResolvedValue({
      creditCardAccountId: "card-1",
      consentId: "consent-1",
      consent: {
        organizationName: "Banco Teste",
        organizationLogo: "logo",
      },
      paymentMethod: [],
      bills: [],
      limits: [],
    });
    prisma.paymentMethod.upsert.mockResolvedValue({});
    prisma.paymentMethod.deleteMany.mockResolvedValue({ count: 0 });
  });

  it("syncs directly by accountId without calling list endpoint", async () => {
    const request = new Request(
      "http://localhost/api/credit-card/accounts/card-1",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consentId: "consent-1" }),
      }
    );

    const response = await POST(request, {
      params: { accountId: "card-1" },
    });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.creditCard.creditCardAccountId).toBe("card-1");
    expect(creditCardsApi.getAllCreditCards).not.toHaveBeenCalled();
    expect(creditCardsApi.getCreditCardById).toHaveBeenCalledWith(
      "consent-1",
      "card-1"
    );
    expect(prisma.creditCard.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          detailsSyncedAt: expect.any(Date),
        }),
        update: expect.objectContaining({
          detailsSyncedAt: expect.any(Date),
        }),
      })
    );
  });

  it("returns 503 when refresh fails and target card is not available in snapshot", async () => {
    syncResourcesInventoryForConsents.mockResolvedValueOnce({
      byConsent: new Map([["consent-1", []]]),
      hadRefreshFailures: true,
      refreshFailedConsentIds: ["consent-1"],
    });

    const request = new Request(
      "http://localhost/api/credit-card/accounts/card-1",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consentId: "consent-1" }),
      }
    );

    const response = await POST(request, {
      params: { accountId: "card-1" },
    });
    const payload = await response.json();

    expect(response.status).toBe(503);
    expect(payload.message).toContain("Não foi possível atualizar os recursos");
    expect(creditCardsApi.getCreditCardById).not.toHaveBeenCalled();
  });

  it("continues when refresh fails but target card remains in snapshot", async () => {
    syncResourcesInventoryForConsents.mockResolvedValueOnce({
      byConsent: new Map([
        [
          "consent-1",
          [
            {
              consentId: "consent-1",
              resourceId: "card-1",
              type: "CREDIT_CARD_ACCOUNT",
              status: "AVAILABLE",
            },
          ],
        ],
      ]),
      hadRefreshFailures: true,
      refreshFailedConsentIds: ["consent-1"],
    });

    const request = new Request(
      "http://localhost/api/credit-card/accounts/card-1",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consentId: "consent-1" }),
      }
    );

    const response = await POST(request, {
      params: { accountId: "card-1" },
    });

    expect(response.status).toBe(200);
    expect(creditCardsApi.getCreditCardById).toHaveBeenCalledWith(
      "consent-1",
      "card-1"
    );
  });

  it("returns 404 when consent does not belong to authenticated user", async () => {
    prisma.consent.findUnique.mockResolvedValueOnce(null);

    const request = new Request(
      "http://localhost/api/credit-card/accounts/card-1",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consentId: "consent-1" }),
      }
    );

    const response = await POST(request, {
      params: { accountId: "card-1" },
    });

    expect(response.status).toBe(404);
    expect(syncResourcesInventoryForConsents).not.toHaveBeenCalled();
    expect(creditCardsApi.getCreditCardById).not.toHaveBeenCalled();
  });

  it("returns 500 when credit card details are incomplete", async () => {
    creditCardsApi.getCreditCardById.mockResolvedValueOnce({
      name: "Card",
      productType: "CREDITO",
      paymentMethod: [],
    });

    const request = new Request(
      "http://localhost/api/credit-card/accounts/card-1",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consentId: "consent-1" }),
      }
    );

    const response = await POST(request, {
      params: { accountId: "card-1" },
    });

    expect(response.status).toBe(500);
    expect(prisma.creditCard.upsert).not.toHaveBeenCalled();
  });
});
