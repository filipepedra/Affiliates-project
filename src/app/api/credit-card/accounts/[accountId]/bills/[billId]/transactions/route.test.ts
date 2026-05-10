import { GET, POST } from "./route";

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
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    creditCardBill: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
    creditCardTransaction: {
      findMany: jest.fn(),
      upsert: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@/open-finance/api", () => ({
  creditCardsApi: {
    getBillTransactions: jest.fn(),
  },
}));
const { creditCardsApi } = jest.requireMock("@/open-finance/api");

jest.mock("@/lib/serializers/credit-card-transaction", () => ({
  serializeCreditCardTransaction: jest.fn(
    (transaction: unknown) => transaction
  ),
}));

describe("POST /api/credit-card/accounts/[accountId]/bills/[billId]/transactions", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    auth.mockResolvedValue({ userId: "clerk-1" });
    prisma.user.findUnique.mockResolvedValue({ id: "user-1" });
    prisma.creditCard.findFirst.mockResolvedValue({
      id: "internal-card-1",
      creditCardAccountId: "card-1",
      consentId: "consent-1",
      lastTransactionUpdate: null,
    });
    prisma.creditCardBill.findFirst.mockResolvedValue({
      id: "internal-bill-A",
      billId: "bill-A",
    });
    prisma.creditCardBill.findMany.mockResolvedValue([
      { id: "internal-bill-A", billId: "bill-A" },
      { id: "internal-bill-B", billId: "bill-B" },
    ]);
    prisma.creditCard.update.mockResolvedValue({});
  });

  it("uses the returned transaction billId to resolve the internal bill relation", async () => {
    creditCardsApi.getBillTransactions.mockResolvedValue([
      {
        transactionId: "tx-1",
        identificationNumber: "pm-1",
        transactionName: "Compra",
        billId: "bill-B",
        creditDebitType: "DEBITO",
        transactionType: "PAGAMENTO",
        transactionalAdditionalInfo: null,
        paymentType: null,
        feeType: null,
        feeTypeAdditionalInfo: null,
        otherCreditsType: null,
        otherCreditsAdditionalInfo: null,
        chargeIdentificator: null,
        chargeNumber: null,
        brazilianAmount: { amount: "10.00", currency: "BRL" },
        amount: { amount: "10.00", currency: "BRL" },
        transactionDateTime: "2026-04-15T12:00:00Z",
        billPostDate: "2026-04-15",
        payeeMCC: null,
      },
    ]);
    prisma.creditCardTransaction.upsert.mockImplementation(
      async ({ create }: { create: Record<string, unknown> }) => ({
        ...create,
        creditCard: {
          consent: {
            organizationLogo: null,
            organizationName: "Banco Teste",
          },
        },
      })
    );

    const response = await POST(new Request("http://localhost"), {
      params: { accountId: "card-1", billId: "bill-A" },
    });

    expect(response.status).toBe(200);
    expect(prisma.creditCardBill.findMany).toHaveBeenCalledWith({
      where: {
        creditCardId: "internal-card-1",
        billId: { in: ["bill-B"] },
      },
      select: { id: true, billId: true },
    });
    expect(prisma.creditCardTransaction.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          creditCardId_transactionId: {
            creditCardId: "internal-card-1",
            transactionId: "tx-1",
          },
        },
        create: expect.objectContaining({
          creditCardId: "internal-card-1",
          billId: "bill-B",
          billIdPlaceholder: "bill-B",
          creditCardBillId: "internal-bill-B",
        }),
        update: expect.objectContaining({
          billId: "bill-B",
          billIdPlaceholder: "bill-B",
          creditCardBillId: "internal-bill-B",
        }),
      })
    );
  });

  it("keeps transactions without provider billId unlinked", async () => {
    creditCardsApi.getBillTransactions.mockResolvedValue([
      {
        transactionId: "tx-no-bill",
        identificationNumber: "pm-1",
        transactionName: "Compra",
        billId: null,
        creditDebitType: "DEBITO",
        transactionType: "PAGAMENTO",
        transactionalAdditionalInfo: null,
        paymentType: null,
        feeType: null,
        feeTypeAdditionalInfo: null,
        otherCreditsType: null,
        otherCreditsAdditionalInfo: null,
        chargeIdentificator: null,
        chargeNumber: null,
        brazilianAmount: { amount: "10.00", currency: "BRL" },
        amount: { amount: "10.00", currency: "BRL" },
        transactionDateTime: "2026-04-15T12:00:00Z",
        billPostDate: "2026-04-15",
        payeeMCC: null,
      },
    ]);
    prisma.creditCardTransaction.upsert.mockImplementation(
      async ({ create }: { create: Record<string, unknown> }) => ({
        ...create,
        creditCard: {
          consent: {
            organizationLogo: null,
            organizationName: "Banco Teste",
          },
        },
      })
    );

    const response = await POST(new Request("http://localhost"), {
      params: { accountId: "card-1", billId: "bill-A" },
    });

    expect(response.status).toBe(200);
    expect(prisma.creditCardBill.findMany).not.toHaveBeenCalled();
    expect(prisma.creditCardTransaction.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          billId: null,
          billIdPlaceholder: null,
          creditCardBillId: null,
        }),
        update: expect.objectContaining({
          billId: null,
          billIdPlaceholder: null,
          creditCardBillId: null,
        }),
      })
    );
  });
});

describe("GET /api/credit-card/accounts/[accountId]/bills/[billId]/transactions", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    auth.mockResolvedValue({ userId: "clerk-1" });
    prisma.user.findUnique.mockResolvedValue({ id: "user-1" });
    prisma.creditCard.findUnique.mockResolvedValue({ id: "internal-card-1" });
    prisma.creditCardBill.findFirst.mockResolvedValue({
      id: "internal-bill-A",
      creditCardId: "internal-card-1",
    });
    prisma.creditCardTransaction.findMany.mockResolvedValue([]);
  });

  it("verifies bill ownership and queries transactions by internal bill id", async () => {
    const response = await GET(new Request("http://localhost"), {
      params: { accountId: "card-1", billId: "bill-A" },
    });

    expect(response.status).toBe(200);
    expect(prisma.creditCard.findUnique).toHaveBeenCalledWith({
      where: {
        userId_creditCardAccountId: {
          userId: "user-1",
          creditCardAccountId: "card-1",
        },
      },
      select: { id: true },
    });
    expect(prisma.creditCardBill.findFirst).toHaveBeenCalledWith({
      where: {
        billId: "bill-A",
        creditCardId: "internal-card-1",
      },
      select: { id: true, creditCardId: true },
    });
    expect(prisma.creditCardTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          creditCardBillId: "internal-bill-A",
          creditCardId: "internal-card-1",
        }),
      })
    );
  });

  it("returns 404 when the bill is not owned by the user/card", async () => {
    prisma.creditCardBill.findFirst.mockResolvedValueOnce(null);

    const response = await GET(new Request("http://localhost"), {
      params: { accountId: "card-1", billId: "bill-A" },
    });

    expect(response.status).toBe(404);
    expect(prisma.creditCardTransaction.findMany).not.toHaveBeenCalled();
  });
});
