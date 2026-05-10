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

jest.mock("@/open-finance/resources-inventory", () => ({
  getAvailableResourceIdsForConsent: jest.fn(),
}));
const { getAvailableResourceIdsForConsent } = jest.requireMock(
  "@/open-finance/resources-inventory"
);

jest.mock("@/lib/serializers/credit-card", () => ({
  serializeCreditCard: jest.fn((card: unknown) => card),
}));

describe("POST /api/credit-card/accounts", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    auth.mockResolvedValue({ userId: "clerk-1" });
    prisma.user.findUnique.mockResolvedValue({ id: "user-1", name: "User" });
    prisma.consent.findUnique.mockResolvedValue({
      consentId: "consent-1",
      userId: "user-1",
    });
    getAvailableResourceIdsForConsent.mockResolvedValue({
      resourceIds: ["card-1"],
      hadRefreshFailures: false,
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
      id: "card-db-1",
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
    prisma.paymentMethod.upsert.mockResolvedValue({
      id: "pm-db-1",
      identificationNumber: "pm-1",
      isMultipleCreditCard: false,
      creditCardId: "card-db-1",
    });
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
          detailsSyncedAt: expect.any(Date),
        }),
        update: expect.objectContaining({
          detailsSyncedAt: expect.any(Date),
        }),
      })
    );
    expect(prisma.paymentMethod.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          creditCardId_identificationNumber: {
            creditCardId: "card-db-1",
            identificationNumber: "pm-1",
          },
        },
        create: expect.objectContaining({
          creditCardId: "card-db-1",
        }),
      })
    );
    expect(prisma.paymentMethod.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          creditCardId: "card-db-1",
        }),
      })
    );
    expect(payload.creditCards[0].paymentMethod).toEqual([
      {
        id: "pm-db-1",
        identificationNumber: "pm-1",
        isMultipleCreditCard: false,
      },
    ]);
  });

  it("returns 503 when card resource refresh fails and no card resources are available", async () => {
    getAvailableResourceIdsForConsent.mockResolvedValueOnce({
      resourceIds: [],
      hadRefreshFailures: true,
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

  it("continues syncing when refresh fails but persisted card resources exist", async () => {
    getAvailableResourceIdsForConsent.mockResolvedValueOnce({
      resourceIds: ["card-1"],
      hadRefreshFailures: true,
    });

    const request = new Request("http://localhost/api/credit-card/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ consentId: "consent-1" }),
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.updatedCount).toBe(1);
    expect(creditCardsApi.getCreditCardById).toHaveBeenCalledWith(
      "consent-1",
      "card-1"
    );
  });

  it("returns 404 when consent does not belong to authenticated user", async () => {
    prisma.consent.findUnique.mockResolvedValueOnce(null);

    const request = new Request("http://localhost/api/credit-card/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ consentId: "consent-1" }),
    });

    const response = await POST(request);

    expect(response.status).toBe(404);
    expect(getAvailableResourceIdsForConsent).not.toHaveBeenCalled();
    expect(creditCardsApi.getCreditCardById).not.toHaveBeenCalled();
  });

  it("counts incomplete credit card details as failed update", async () => {
    creditCardsApi.getCreditCardById.mockResolvedValueOnce({
      name: "Card",
      creditCardNetwork: "VISA",
      paymentMethod: [],
    });

    const request = new Request("http://localhost/api/credit-card/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ consentId: "consent-1" }),
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.updatedCount).toBe(0);
    expect(payload.failedToUpdateCount).toBe(1);
    expect(prisma.creditCard.upsert).not.toHaveBeenCalled();
  });
});
