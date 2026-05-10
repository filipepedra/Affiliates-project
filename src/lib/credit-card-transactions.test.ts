import { auth } from "@clerk/nextjs/server";

import { prisma } from "@/lib/prisma";
import { updateCreditCardTransactions } from "./credit-card-transactions";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));

jest.mock("@/open-finance/api", () => ({}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
    },
    creditCard: {
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    creditCardTransaction: {
      upsert: jest.fn(),
    },
  },
}));

jest.mock("@/lib/serializers/credit-card-transaction", () => ({
  serializeCreditCardTransaction: jest.fn(
    (transaction: { id: string; transactionId: string }) => ({
      id: transaction.id,
      transactionId: transaction.transactionId,
    })
  ),
}));

const mockedAuth = auth as jest.Mock;
const mockedPrisma = prisma as unknown as {
  user: { findUnique: jest.Mock };
  creditCard: { findFirst: jest.Mock; update: jest.Mock };
  creditCardTransaction: { upsert: jest.Mock };
};

describe("updateCreditCardTransactions", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedAuth.mockResolvedValue({ userId: "clerk-user-1" });
    mockedPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      clerkId: "clerk-user-1",
    });
    mockedPrisma.creditCard.findFirst.mockResolvedValue({
      id: "internal-card-1",
      creditCardAccountId: "external-card-1",
      consentId: "consent-1",
      lastTransactionUpdate: null,
      bills: [{ id: "internal-bill-1", billId: "bill-1" }],
    });
    mockedPrisma.creditCardTransaction.upsert.mockResolvedValue({
      id: "stored-tx-1",
      transactionId: "tx-1",
    });
    mockedPrisma.creditCard.update.mockResolvedValue({});
  });

  it("persists fetched transactions by internal creditCardId", async () => {
    const getTransactionsFn = jest.fn().mockResolvedValue({
      data: [
        {
          transactionId: "tx-1",
          identificationNumber: "pm-1",
          transactionName: "Compra",
          billId: "bill-1",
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
          brazilianAmount: { amount: "42.50", currency: "BRL" },
          amount: { amount: "42.50", currency: "BRL" },
          transactionDateTime: "2026-05-01T12:00:00Z",
          billPostDate: "2026-05-01",
          payeeMCC: null,
        },
      ],
      links: { self: "self" },
    });

    const response = await updateCreditCardTransactions({
      accountId: "external-card-1",
      getTransactionsFn,
      errorMessage: "Erro ao buscar transações",
      successMessage: "Transações atualizadas",
    });

    expect(response.status).toBe(200);
    expect(mockedPrisma.creditCardTransaction.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          creditCardId_transactionId: {
            creditCardId: "internal-card-1",
            transactionId: "tx-1",
          },
        },
        create: expect.objectContaining({
          transactionId: "tx-1",
          creditCardId: "internal-card-1",
          creditCardAccountId: "external-card-1",
          userId: "user-1",
        }),
      })
    );
    expect(mockedPrisma.creditCard.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "internal-card-1" },
      })
    );
  });
});
