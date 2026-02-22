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

describe("POST /api/credit-card/accounts", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    auth.mockResolvedValue({ userId: "clerk-1" });
    prisma.user.findUnique.mockResolvedValue({ id: "user-1", name: "User" });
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
      productAdditionalInfo: "Gold",
      creditCardNetwork: "VISA",
      networkAdditionalInfo: null,
      paymentMethod: [
        {
          identificationNumber: "pm-1",
          isMultipleCreditCard: false,
        },
      ],
    });
    prisma.creditCard.upsert.mockResolvedValue({
      creditCardAccountId: "card-1",
      consentId: "consent-1",
      brandName: null,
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

  it("syncs using resources + by-ID details and avoids list endpoint", async () => {
    const request = new Request("http://localhost/api/credit-card/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ consentId: "consent-1" }),
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.updatedCount).toBe(1);
    expect(creditCardsApi.getAllCreditCards).not.toHaveBeenCalled();
    expect(creditCardsApi.getCreditCardById).toHaveBeenCalledWith(
      "consent-1",
      "card-1"
    );
    expect(prisma.creditCard.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          brandName: null,
          companyCnpj: null,
        }),
      })
    );
  });

  it("returns 503 when card resource refresh fails and no card resources are available", async () => {
    syncResourcesInventoryForConsents.mockResolvedValueOnce({
      byConsent: new Map([["consent-1", []]]),
      hadRefreshFailures: true,
      refreshFailedConsentIds: ["consent-1"],
    });

    const request = new Request("http://localhost/api/credit-card/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ consentId: "consent-1" }),
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(503);
    expect(payload.message).toContain("Não foi possível atualizar os recursos");
    expect(creditCardsApi.getCreditCardById).not.toHaveBeenCalled();
  });
});
