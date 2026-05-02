import {
  syncNewUnifiedTransactionsForUser,
  syncNewUnifiedTransactionsWithoutCategories,
} from "./sync-new-unified-transactions";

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
    $queryRaw: jest.fn(),
  },
}));
const { prisma } = jest.requireMock("./prisma");
const { categorizeTransactionsBatch } = jest.requireMock(
  "./transactions/categorization/transaction-categorization-with-cache"
);
const { transformCreditCardTransaction } = jest.requireMock(
  "./transactions/unified-transactions/unified-transactions"
);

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

function mockCandidateQueries(
  accountIds: string[] = [],
  creditCardIds: string[] = []
) {
  prisma.$queryRaw
    .mockResolvedValueOnce(accountIds.map(id => ({ id })))
    .mockResolvedValueOnce(creditCardIds.map(id => ({ id })));
}

function expectCandidateSql(
  callIndex: number,
  {
    sourceTable,
    sourceType,
    userId,
  }: {
    sourceTable: string;
    sourceType: "account" | "credit_card";
    userId: string;
  }
) {
  const [strings, ...values] = prisma.$queryRaw.mock.calls[callIndex];
  const sql = strings.join("?");

  expect(sql).toContain(sourceTable);
  expect(sql).toContain(`ut."sourceType" = '${sourceType}'`);
  expect(sql).toContain('ut."transactionId" =');
  expect(values).toEqual(expect.arrayContaining([userId, userId]));
}

describe("syncNewUnifiedTransactionsWithoutCategories", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.transaction.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.findMany.mockResolvedValue([]);
    prisma.unifiedTransactions.createMany.mockResolvedValue({ count: 1 });
    categorizeTransactionsBatch.mockResolvedValue({ categoryMap: new Map() });
    transformCreditCardTransaction.mockImplementation(
      (tx: Record<string, unknown>) => ({
        sourceType: "credit_card",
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
        accountId: tx.creditCardAccountId,
        bankName: "Banco C",
        sameHolder: false,
        partiePersonType: null,
        partieCnpjCpf: null,
        monthYear: "2026-01",
        dayOfWeek: 4,
        amountAbs: tx.amount,
        isBillPayment: false,
        isInvestment: false,
      })
    );
  });

  it("projects account transactions through UserAccountAccess joins", async () => {
    mockCandidateQueries(["row-1"]);
    prisma.transaction.findMany.mockResolvedValue([
      {
        id: "row-1",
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
    mockCandidateQueries(["row-revoked"]);
    prisma.transaction.findMany.mockResolvedValue([
      {
        id: "row-revoked",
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

  it("syncNewUnifiedTransactionsWithoutCategories excludes already projected rows through NOT EXISTS candidates", async () => {
    mockCandidateQueries(["candidate-account"], ["candidate-card"]);
    prisma.transaction.findMany.mockResolvedValue([
      {
        id: "candidate-account",
        transactionId: "tx-candidate-account",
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
    prisma.creditCardTransaction.findMany.mockResolvedValue([]);

    await syncNewUnifiedTransactionsWithoutCategories("user-1");

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    expectCandidateSql(0, {
      sourceTable: 'FROM "Transaction" t',
      sourceType: "account",
      userId: "user-1",
    });
    expectCandidateSql(1, {
      sourceTable: 'FROM "CreditCardTransaction" cct',
      sourceType: "credit_card",
      userId: "user-1",
    });
    expect(prisma.unifiedTransactions.findMany).not.toHaveBeenCalled();
    expect(prisma.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: {
            in: ["candidate-account"],
          },
        }),
      })
    );
    expect(prisma.creditCardTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: {
            in: ["candidate-card"],
          },
        }),
      })
    );
  });

  it("returns without writes when both candidate queries are empty", async () => {
    mockCandidateQueries([], []);

    const result = await syncNewUnifiedTransactionsWithoutCategories("user-1");

    expect(result).toEqual({
      totalProcessed: 0,
      needsCategorization: false,
    });
    expect(prisma.transaction.findMany).not.toHaveBeenCalled();
    expect(prisma.creditCardTransaction.findMany).not.toHaveBeenCalled();
    expect(prisma.unifiedTransactions.createMany).not.toHaveBeenCalled();
  });
});

describe("syncNewUnifiedTransactionsForUser", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.transaction.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.findMany.mockResolvedValue([]);
    prisma.unifiedTransactions.createMany.mockResolvedValue({ count: 1 });
    categorizeTransactionsBatch.mockResolvedValue({ categoryMap: new Map() });
    transformCreditCardTransaction.mockImplementation(
      (tx: Record<string, unknown>) => ({
        sourceType: "credit_card",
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
        accountId: tx.creditCardAccountId,
        bankName: "Banco C",
        sameHolder: false,
        partiePersonType: null,
        partieCnpjCpf: null,
        monthYear: "2026-01",
        dayOfWeek: 4,
        amountAbs: tx.amount,
        isBillPayment: false,
        isInvestment: false,
      })
    );
  });

  it("syncNewUnifiedTransactionsForUser uses the same NOT EXISTS candidate selection", async () => {
    mockCandidateQueries(["candidate-account"], []);
    prisma.transaction.findMany.mockResolvedValue([
      {
        id: "candidate-account",
        transactionId: "tx-categorized",
        transactionName: "Mercado",
        transactionDateTime: new Date("2026-01-01T00:00:00Z"),
        amount: 120,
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
    categorizeTransactionsBatch.mockResolvedValue({
      categoryMap: new Map([["tx-categorized", "Alimentação"]]),
    });

    await syncNewUnifiedTransactionsForUser("user-1");

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    expect(prisma.unifiedTransactions.findMany).not.toHaveBeenCalled();
    expect(prisma.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: {
            in: ["candidate-account"],
          },
        }),
      })
    );
    expect(prisma.creditCardTransaction.findMany).not.toHaveBeenCalled();
    expect(categorizeTransactionsBatch).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          transactionId: "tx-categorized",
        }),
      ]),
      { verbose: false }
    );
    expect(prisma.unifiedTransactions.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({
            transactionId: "tx-categorized",
            category: "Restaurantes e bares",
          }),
        ]),
      })
    );
  });

  it("returns without categorization or writes when both candidate queries are empty", async () => {
    mockCandidateQueries([], []);

    const result = await syncNewUnifiedTransactionsForUser("user-1");

    expect(result).toEqual({
      accountTransactions: 0,
      creditCardTransactions: 0,
      totalProcessed: 0,
    });
    expect(prisma.transaction.findMany).not.toHaveBeenCalled();
    expect(prisma.creditCardTransaction.findMany).not.toHaveBeenCalled();
    expect(categorizeTransactionsBatch).not.toHaveBeenCalled();
    expect(prisma.unifiedTransactions.createMany).not.toHaveBeenCalled();
  });

  it("processes credit-card candidates when account candidates are empty", async () => {
    mockCandidateQueries([], ["candidate-card"]);
    prisma.creditCardTransaction.findMany.mockResolvedValue([
      {
        id: "candidate-card",
        transactionId: "tx-card",
        transactionName: "Cartão",
        transactionDateTime: new Date("2026-01-01T00:00:00Z"),
        amount: 50,
        creditCardAccountId: "card-1",
        userId: "user-1",
        creditCard: {
          consent: { organizationName: "Banco C" },
        },
        user: { cpf: "12345678900" },
      },
    ]);
    categorizeTransactionsBatch.mockResolvedValue({
      categoryMap: new Map([["tx-card", "Transporte"]]),
    });

    const result = await syncNewUnifiedTransactionsForUser("user-1");

    expect(result).toEqual({
      accountTransactions: 0,
      creditCardTransactions: 1,
      totalProcessed: 1,
    });
    expect(prisma.transaction.findMany).not.toHaveBeenCalled();
    expect(prisma.creditCardTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: {
            in: ["candidate-card"],
          },
          userId: "user-1",
        }),
      })
    );
    expect(prisma.unifiedTransactions.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({
            sourceType: "credit_card",
            transactionId: "tx-card",
            userId: "user-1",
            category: "Transporte",
          }),
        ]),
      })
    );
  });
});
