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
    $queryRaw: jest.fn(),
  },
}));
const { prisma } = jest.requireMock("./prisma");
const { categorizeTransactionsBatch } = jest.requireMock(
  "./transactions/categorization/transaction-categorization-with-cache"
);
const { processBillPayments } = jest.requireMock("./bill-payment-identifier");
const { processInvestments } = jest.requireMock("./investment-identifier");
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
    bankName:
      (tx.account as { organizationName?: string | null } | undefined)
        ?.organizationName ?? "Banco A",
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
  accountRows: Array<Record<string, unknown>> = [],
  creditCardRows: Array<Record<string, unknown>> = []
) {
  prisma.$queryRaw
    .mockResolvedValueOnce(accountRows)
    .mockResolvedValueOnce(creditCardRows);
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
  if (sourceType === "credit_card") {
    expect(sql).toContain('ON cc."id" = cct."creditCardId"');
    expect(sql).toContain('AND cc."userId" = cct."userId"');
    expect(sql).toContain('ut."accountId" = cct."creditCardAccountId"');
  }
  expect(values).toEqual(expect.arrayContaining([userId, userId]));
}

describe("syncNewUnifiedTransactionsWithoutCategories", () => {
  beforeEach(() => {
    jest.clearAllMocks();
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
        bankName:
          (
            tx.creditCard as
              | { consent?: { organizationName?: string | null } }
              | undefined
          )?.consent?.organizationName ?? "Banco C",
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
    mockCandidateQueries([
      {
        transactionId: "tx-1",
        transactionName: "PIX",
        transactionDateTime: new Date("2026-01-01T00:00:00Z"),
        amount: 100,
        currency: "BRL",
        creditDebitType: "DEBITO",
        accountId: "acc-1",
        partieCnpjCpf: null,
        partiePersonType: null,
        accessUserId: "user-1",
        userCpf: "12345678900",
        userName: "User",
        organizationName: "Banco A",
      },
    ]);

    await syncNewUnifiedTransactionsWithoutCategories("user-1");

    expectCandidateSql(0, {
      sourceTable: 'FROM "Transaction" t',
      sourceType: "account",
      userId: "user-1",
    });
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
    mockCandidateQueries([
      {
        transactionId: "tx-revoked",
        transactionName: "TED",
        transactionDateTime: new Date("2026-01-02T00:00:00Z"),
        amount: 80,
        currency: "BRL",
        creditDebitType: "DEBITO",
        accountId: "acc-1",
        partieCnpjCpf: null,
        partiePersonType: null,
        accessUserId: "user-1",
        userCpf: "12345678900",
        userName: "User",
        organizationName: "Banco A",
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

  it("syncNewUnifiedTransactionsWithoutCategories fetches new rows directly through NOT EXISTS", async () => {
    mockCandidateQueries(
      [
        {
          transactionId: "tx-candidate-account",
          transactionName: "PIX",
          transactionDateTime: new Date("2026-01-01T00:00:00Z"),
          amount: 100,
          currency: "BRL",
          creditDebitType: "DEBITO",
          accountId: "acc-1",
          partieCnpjCpf: null,
          partiePersonType: null,
          accessUserId: "user-1",
          userCpf: "12345678900",
          userName: "User",
          organizationName: "Banco A",
        },
      ],
      [
        {
          transactionId: "tx-candidate-card",
          transactionName: "Cartão",
          transactionDateTime: new Date("2026-01-01T00:00:00Z"),
          billPostDate: null,
          paymentType: null,
          otherCreditsType: null,
          chargeNumber: null,
          amount: 50,
          brazilianAmount: 50,
          currency: "BRL",
          creditDebitType: "DEBITO",
          transactionType: "PAGAMENTO",
          payeeMCC: null,
          chargeIdentificator: null,
          feeType: null,
          userId: "user-1",
          creditCardAccountId: "card-1",
          organizationName: "Banco C",
        },
      ]
    );

    prisma.unifiedTransactions.createMany.mockResolvedValue({ count: 2 });
    processBillPayments.mockImplementationOnce(
      (transactions: Array<Record<string, unknown>>) =>
        transactions.map(tx => ({
          ...tx,
          isBillPayment: tx.transactionId === "tx-candidate-account",
        }))
    );

    const result = await syncNewUnifiedTransactionsWithoutCategories("user-1");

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
    expect(processBillPayments).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          sourceType: "account",
          transactionId: "tx-candidate-account",
        }),
        expect.objectContaining({
          sourceType: "credit_card",
          transactionId: "tx-candidate-card",
        }),
      ],
      {
        providerScopeByTransactionId: expect.any(Map),
      }
    );
    expect(processInvestments).toHaveBeenCalledWith([
      expect.objectContaining({
        sourceType: "account",
        transactionId: "tx-candidate-account",
        isBillPayment: true,
      }),
      expect.objectContaining({
        sourceType: "credit_card",
        transactionId: "tx-candidate-card",
        isBillPayment: false,
      }),
    ]);
    expect(processBillPayments.mock.invocationCallOrder[0]).toBeLessThan(
      processInvestments.mock.invocationCallOrder[0]
    );
    expect(prisma.unifiedTransactions.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({
            sourceType: "account",
            transactionId: "tx-candidate-account",
          }),
          expect.objectContaining({
            sourceType: "credit_card",
            transactionId: "tx-candidate-card",
          }),
        ]),
      })
    );
    expect(result).toEqual({
      totalProcessed: 2,
      needsCategorization: true,
      uncategorizedCount: 1,
    });
  });

  it("does not issue unbounded id IN fetches after candidate selection", async () => {
    mockCandidateQueries([
      {
        transactionId: "tx-candidate-account",
        transactionName: "PIX",
        transactionDateTime: new Date("2026-01-01T00:00:00Z"),
        amount: 100,
        currency: "BRL",
        creditDebitType: "DEBITO",
        accountId: "acc-1",
        partieCnpjCpf: null,
        partiePersonType: null,
        accessUserId: "user-1",
        userCpf: "12345678900",
        userName: "User",
        organizationName: "Banco A",
      },
    ]);

    await syncNewUnifiedTransactionsWithoutCategories("user-1");

    for (const [strings] of prisma.$queryRaw.mock.calls) {
      expect(strings.join("?")).not.toContain(" IN ");
    }
  });

  it("returns without writes when both candidate queries are empty", async () => {
    mockCandidateQueries([], []);

    const result = await syncNewUnifiedTransactionsWithoutCategories("user-1");

    expect(result).toEqual({
      totalProcessed: 0,
      needsCategorization: false,
    });
    expect(prisma.unifiedTransactions.createMany).not.toHaveBeenCalled();
  });

  it("passes Itaú provider scope into bill-payment processing and excludes marked rows from categorization need", async () => {
    mockCandidateQueries(
      [],
      [
        {
          transactionId: "tx-itau-card-bill",
          transactionName: "TOTAL FATURA ITAUCARD",
          transactionDateTime: new Date("2026-01-01T00:00:00Z"),
          billPostDate: null,
          paymentType: null,
          otherCreditsType: null,
          chargeNumber: null,
          amount: 50,
          brazilianAmount: 50,
          currency: "BRL",
          creditDebitType: "CREDITO",
          transactionType: "OUTROS",
          payeeMCC: null,
          chargeIdentificator: null,
          feeType: null,
          userId: "user-1",
          creditCardAccountId: "card-1",
          organizationName: "Itaú Unibanco",
        },
      ]
    );
    processBillPayments.mockImplementationOnce(
      (
        transactions: Array<Record<string, unknown>>,
        options: { providerScopeByTransactionId: Map<string, string> }
      ) =>
        transactions.map(tx => ({
          ...tx,
          isBillPayment:
            options.providerScopeByTransactionId.get(
              `${tx.sourceType}:${tx.accountId}:${tx.transactionId}`
            ) === "itau",
        }))
    );

    const result = await syncNewUnifiedTransactionsWithoutCategories("user-1");

    const [, options] = processBillPayments.mock.calls[0];
    expect(
      options.providerScopeByTransactionId.get(
        "credit_card:card-1:tx-itau-card-bill"
      )
    ).toBe("itau");
    expect(processInvestments).toHaveBeenCalledWith([
      expect.objectContaining({
        transactionId: "tx-itau-card-bill",
        isBillPayment: true,
      }),
    ]);
    expect(result).toEqual({
      totalProcessed: 1,
      needsCategorization: false,
      uncategorizedCount: 0,
    });
  });
});

describe("syncNewUnifiedTransactionsForUser", () => {
  beforeEach(() => {
    jest.clearAllMocks();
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
        bankName:
          (
            tx.creditCard as
              | { consent?: { organizationName?: string | null } }
              | undefined
          )?.consent?.organizationName ?? "Banco C",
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

  it("syncNewUnifiedTransactionsForUser uses direct NOT EXISTS row selection", async () => {
    mockCandidateQueries([
      {
        transactionId: "tx-categorized",
        transactionName: "Mercado",
        transactionDateTime: new Date("2026-01-01T00:00:00Z"),
        amount: 120,
        currency: "BRL",
        creditDebitType: "DEBITO",
        accountId: "acc-1",
        partieCnpjCpf: null,
        partiePersonType: null,
        accessUserId: "user-1",
        userCpf: "12345678900",
        userName: "User",
        organizationName: "Banco A",
      },
    ]);
    categorizeTransactionsBatch.mockResolvedValue({
      categoryMap: new Map([["tx-categorized", "Alimentação"]]),
    });

    await syncNewUnifiedTransactionsForUser("user-1");

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    expect(prisma.unifiedTransactions.findMany).not.toHaveBeenCalled();
    expectCandidateSql(0, {
      sourceTable: 'FROM "Transaction" t',
      sourceType: "account",
      userId: "user-1",
    });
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
    expect(categorizeTransactionsBatch).not.toHaveBeenCalled();
    expect(prisma.unifiedTransactions.createMany).not.toHaveBeenCalled();
  });

  it("processes credit-card candidates when account candidates are empty", async () => {
    mockCandidateQueries(
      [],
      [
        {
          transactionId: "tx-card",
          transactionName: "Cartão",
          transactionDateTime: new Date("2026-01-01T00:00:00Z"),
          billPostDate: null,
          paymentType: null,
          otherCreditsType: null,
          chargeNumber: null,
          amount: 50,
          brazilianAmount: 50,
          currency: "BRL",
          creditDebitType: "DEBITO",
          transactionType: "PAGAMENTO",
          payeeMCC: null,
          chargeIdentificator: null,
          feeType: null,
          userId: "user-1",
          creditCardAccountId: "card-1",
          organizationName: "Banco C",
        },
      ]
    );
    categorizeTransactionsBatch.mockResolvedValue({
      categoryMap: new Map([["tx-card", "Transporte"]]),
    });

    const result = await syncNewUnifiedTransactionsForUser("user-1");

    expect(result).toEqual({
      accountTransactions: 0,
      creditCardTransactions: 1,
      totalProcessed: 1,
    });
    expectCandidateSql(1, {
      sourceTable: 'FROM "CreditCardTransaction" cct',
      sourceType: "credit_card",
      userId: "user-1",
    });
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
