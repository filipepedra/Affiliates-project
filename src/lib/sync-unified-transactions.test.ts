type MockUnifiedTx = {
  userId: string;
  transactionId: string;
};

const txClient = {
  unifiedTransactions: {
    deleteMany: jest.fn(),
    createMany: jest.fn(),
  },
};

const prismaMock = {
  transaction: {
    findMany: jest.fn(),
  },
  creditCardTransaction: {
    findMany: jest.fn(),
  },
  unifiedTransactions: {
    groupBy: jest.fn(),
  },
  $queryRaw: jest.fn(),
  $transaction: jest.fn(),
  $disconnect: jest.fn(),
};

jest.mock("@prisma/client", () => ({
  PrismaClient: jest.fn(() => prismaMock),
}));

jest.mock("./bill-payment-identifier", () => ({
  processBillPayments: jest.fn((items: MockUnifiedTx[]) => items),
}));

jest.mock("./investment-identifier", () => ({
  processInvestments: jest.fn((items: MockUnifiedTx[]) => items),
}));

jest.mock(
  "./transactions/categorization/transaction-categorization-with-cache",
  () => ({
    categorizeTransactionsBatch: jest.fn(async () => ({
      categoryMap: new Map<string, string>(),
    })),
  })
);

jest.mock("./transactions/unified-transactions/unified-transactions", () => ({
  transformAccountTransaction: jest.fn(
    (tx: { userId: string; transactionId: string }) => ({
      userId: tx.userId,
      transactionId: tx.transactionId,
      sourceType: "account",
      transactionName: "PIX",
      amount: 100,
      brazilianAmount: 100,
      currency: "BRL",
      transactionDate: new Date("2026-03-31T00:00:00.000Z"),
      transactionDateTime: new Date("2026-03-31T00:00:00.000Z"),
      creditDebitType: "DEBITO",
      paymentType: null,
      payeeMcc: null,
      chargeNumber: null,
      chargeIdentificator: null,
      otherCreditsType: null,
      feeType: null,
      isInstallment: false,
      accountId: "acc-1",
      bankName: "Banco A",
      sameHolder: false,
      partiePersonType: null,
      partieCnpjCpf: null,
      monthYear: "2026-03",
      dayOfWeek: 2,
      amountAbs: 100,
      isBillPayment: false,
      isInvestment: false,
    })
  ),
  transformCreditCardTransaction: jest.fn(
    (tx: { userId: string; transactionId: string }) => ({
      userId: tx.userId,
      transactionId: tx.transactionId,
      sourceType: "credit_card",
      transactionName: "FATURA",
      amount: 50,
      brazilianAmount: 50,
      currency: "BRL",
      transactionDate: new Date("2026-03-31T00:00:00.000Z"),
      transactionDateTime: new Date("2026-03-31T00:00:00.000Z"),
      creditDebitType: "DEBITO",
      paymentType: null,
      payeeMcc: null,
      chargeNumber: null,
      chargeIdentificator: null,
      otherCreditsType: null,
      feeType: null,
      isInstallment: false,
      accountId: null,
      bankName: "Banco B",
      sameHolder: false,
      partiePersonType: null,
      partieCnpjCpf: null,
      monthYear: "2026-03",
      dayOfWeek: 2,
      amountAbs: 50,
      isBillPayment: false,
      isInvestment: false,
    })
  ),
}));

import { syncUnifiedTransactions } from "./sync-unified-transactions";

describe("syncUnifiedTransactions", () => {
  beforeEach(() => {
    jest.clearAllMocks();

    prismaMock.transaction.findMany.mockResolvedValue([]);
    prismaMock.creditCardTransaction.findMany.mockResolvedValue([]);
    prismaMock.unifiedTransactions.groupBy.mockResolvedValue([]);
    prismaMock.$queryRaw.mockResolvedValue([{ count: 0n }]);
    prismaMock.$disconnect.mockResolvedValue(undefined);

    txClient.unifiedTransactions.deleteMany.mockResolvedValue({ count: 0 });
    txClient.unifiedTransactions.createMany.mockResolvedValue({ count: 0 });
    prismaMock.$transaction.mockImplementation(
      async (cb: (tx: typeof txClient) => unknown) => cb(txClient)
    );
  });

  it("rebuilds unified transactions inside a single prisma transaction", async () => {
    prismaMock.transaction.findMany.mockResolvedValue([
      {
        transactionId: "tx-1",
        account: {
          userAccesses: [{ userId: "user-1", user: {}, consent: {} }],
        },
      },
    ]);

    await syncUnifiedTransactions();

    expect(prismaMock.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: {
          account: {
            include: {
              userAccesses: expect.objectContaining({
                include: expect.any(Object),
              }),
            },
          },
        },
      })
    );
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(txClient.unifiedTransactions.deleteMany).toHaveBeenCalledWith({});
    expect(txClient.unifiedTransactions.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({ transactionId: "tx-1", userId: "user-1" }),
        ]),
        skipDuplicates: true,
      })
    );
  });

  it("keeps account history in rebuild when linked consent is revoked", async () => {
    prismaMock.transaction.findMany.mockResolvedValue([
      {
        transactionId: "tx-revoked",
        account: {
          userAccesses: [
            {
              userId: "user-1",
              user: {},
              consent: { status: "REJECTED", organizationName: "Banco A" },
            },
          ],
        },
      },
    ]);

    await syncUnifiedTransactions();

    const createCall = txClient.unifiedTransactions.createMany.mock.calls[0][0];
    expect(createCall.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          transactionId: "tx-revoked",
          userId: "user-1",
        }),
      ])
    );
  });

  it("fans out one account transaction per linked user access", async () => {
    prismaMock.transaction.findMany.mockResolvedValue([
      {
        transactionId: "tx-shared",
        account: {
          userAccesses: [
            { userId: "user-1", user: {}, consent: {} },
            { userId: "user-2", user: {}, consent: {} },
          ],
        },
      },
    ]);

    await syncUnifiedTransactions();

    const createCall = txClient.unifiedTransactions.createMany.mock.calls[0][0];
    expect(createCall.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          transactionId: "tx-shared",
          userId: "user-1",
        }),
        expect.objectContaining({
          transactionId: "tx-shared",
          userId: "user-2",
        }),
      ])
    );
    expect(createCall.data).toHaveLength(2);
  });
});
