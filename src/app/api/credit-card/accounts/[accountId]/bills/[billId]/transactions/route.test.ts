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
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    creditCardBill: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
    creditCardTransaction: {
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
        creditCardAccountId: "card-1",
        billId: { in: ["bill-B"] },
      },
      select: { id: true, billId: true },
    });
    expect(prisma.creditCardTransaction.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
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
});
