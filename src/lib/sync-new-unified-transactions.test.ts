import { syncNewUnifiedTransactionsWithoutCategories } from "./sync-new-unified-transactions";

jest.mock("./prisma", () => ({
  prisma: {
    unifiedTransactions: {
      findMany: jest.fn(),
      createMany: jest.fn(),
    },
    transaction: {
      findMany: jest.fn(),
    },
    creditCardTransaction: {
      findMany: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("./prisma");

jest.mock("./bill-payment-identifier", () => ({
  processBillPayments: jest.fn((transactions: unknown[]) => transactions),
}));
jest.mock("./investment-identifier", () => ({
  processInvestments: jest.fn((transactions: unknown[]) => transactions),
}));
jest.mock(
  "./transactions/categorization/transaction-categorization-with-cache",
  () => ({
    categorizeTransactionsBatch: jest.fn(),
  })
);
jest.mock("./transactions/unified-transactions/unified-transactions", () => ({
  transformAccountTransaction: jest.fn((tx: Record<string, unknown>) => ({
    sourceType: "account",
    transactionId: tx.transactionId,
    transactionName: tx.transactionName,
    amount: tx.amount,
    brazilianAmount: tx.amount,
    currency: "BRL",
    transactionDate: new Date("2026-01-01T00:00:00Z"),
    transactionDateTime: new Date("2026-01-01T00:00:00Z"),
    creditDebitType: "DEBITO",
    paymentType: null,
    payeeMcc: null,
    chargeNumber: null,
    chargeIdentificator: null,
    otherCreditsType: null,
    feeType: null,
    isInstallment: false,
    userId: tx.userId,
    accountId: tx.accountId,
    bankName: "Banco A",
    sameHolder: false,
    partiePersonType: null,
    partieCnpjCpf: null,
    monthYear: "2026-01",
    dayOfWeek: 4,
    amountAbs: tx.amount,
    isBillPayment: false,
    isInvestment: false,
  })),
  transformCreditCardTransaction: jest.fn(),
}));

describe("syncNewUnifiedTransactionsWithoutCategories", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.unifiedTransactions.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.findMany.mockResolvedValue([]);
    prisma.unifiedTransactions.createMany.mockResolvedValue({ count: 1 });
  });

  it("projects account transactions through UserAccountAccess joins", async () => {
    prisma.transaction.findMany.mockResolvedValue([
      {
        transactionId: "tx-1",
        transactionName: "PIX",
        transactionDateTime: new Date("2026-01-01T00:00:00Z"),
        amount: 100,
        accountId: "acc-1",
        account: {
          userAccesses: [
            {
              userId: "user-1",
              user: { cpf: "12345678900", name: "User" },
              consent: { organizationName: "Banco A" },
            },
          ],
        },
      },
    ]);

    await syncNewUnifiedTransactionsWithoutCategories("user-1");

    expect(prisma.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          account: {
            userAccesses: {
              some: {
                userId: "user-1",
              },
            },
          },
        }),
      })
    );
    expect(prisma.unifiedTransactions.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({
            sourceType: "account",
            transactionId: "tx-1",
            userId: "user-1",
          }),
        ]),
      })
    );
  });

  it("keeps projecting persisted account history even without authorised consent", async () => {
    prisma.transaction.findMany.mockResolvedValue([
      {
        transactionId: "tx-revoked",
        transactionName: "TED",
        transactionDateTime: new Date("2026-01-02T00:00:00Z"),
        amount: 80,
        accountId: "acc-1",
        account: {
          userAccesses: [
            {
              userId: "user-1",
              user: { cpf: "12345678900", name: "User" },
              consent: { organizationName: "Banco A", status: "REJECTED" },
            },
          ],
        },
      },
    ]);

    await syncNewUnifiedTransactionsWithoutCategories("user-1");

    expect(prisma.unifiedTransactions.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({
            sourceType: "account",
            transactionId: "tx-revoked",
            userId: "user-1",
          }),
        ]),
      })
    );
  });
});
