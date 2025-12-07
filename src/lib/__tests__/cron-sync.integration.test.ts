import { performDailyTransactionSync } from "../cron-sync";

jest.mock("@/open-finance/api", () => {
  const accountsApi = {
    getTransactionsCurrent: jest.fn(),
  };
  const creditCardsApi = {
    getBills: jest.fn().mockResolvedValue({ data: [] }),
    getCurrentTransactions: jest.fn().mockResolvedValue({ data: [] }),
    getBillTransactions: jest.fn().mockResolvedValue([]),
  };

  return {
    accountsApi,
    creditCardsApi,
  };
});
const {
  accountsApi: mockAccountsApi,
  creditCardsApi: mockCreditCardsApi,
} = jest.requireMock("@/open-finance/api");

jest.mock("../sync-new-unified-transactions", () => {
  return {
    syncNewUnifiedTransactionsWithoutCategories: jest.fn(),
  };
});
const { syncNewUnifiedTransactionsWithoutCategories: mockSyncNewUnified } =
  jest.requireMock("../sync-new-unified-transactions");

jest.mock("@/inngest/client", () => {
  const send = jest.fn().mockResolvedValue(undefined);
  return {
    inngest: {
      send,
    },
  };
});
const { inngest } = jest.requireMock("@/inngest/client");

jest.mock("@sentry/nextjs", () => ({
  addBreadcrumb: jest.fn(),
}));

jest.mock("@/open-finance/openFinanceTokenManager", () => {
  return {
    openFinanceTokenManager: {
      cleanupAll: jest.fn(),
    },
  };
});
const { openFinanceTokenManager } = jest.requireMock("@/open-finance/openFinanceTokenManager");

jest.mock("../prisma", () => {
  const findMany = jest.fn();
  const createTransactionMany = jest.fn();
  const updateAccount = jest.fn();
  const createCardBillMany = jest.fn();
  const createCardTransactionMany = jest.fn();
  const updateCreditCard = jest.fn();
  const groupBy = jest.fn();

  return {
    prisma: {
      user: { findMany },
      transaction: { createMany: createTransactionMany },
      account: { update: updateAccount },
      creditCardBill: { createMany: createCardBillMany },
      creditCardTransaction: { createMany: createCardTransactionMany },
      creditCard: { update: updateCreditCard },
      unifiedTransactions: { groupBy },
    },
  };
});
const { prisma } = jest.requireMock("../prisma");

type SyncAccount = {
  accountId: string;
  lastTransactionUpdate: Date | null;
  lastTransactionSync: Date | null;
};

describe("performDailyTransactionSync", () => {
  const transactionsByAccount: Record<string, Array<Record<string, unknown>>> = {
    "account-old": [
      buildTransaction("old-1", "2025-02-05T00:00:00.000Z"),
    ],
    "account-new": [
      buildTransaction("new-1", "2025-02-02T00:00:00.000Z"),
      buildTransaction("new-latest", "2025-02-20T00:00:00.000Z"),
    ],
    "account-null": [
      buildTransaction("null-1", "2025-02-18T00:00:00.000Z"),
    ],
  };

  beforeEach(() => {
    jest.clearAllMocks();

    prisma.user.findMany.mockResolvedValue([
      {
        id: "user-1",
        name: "Test User",
        clerkId: "clerk-1",
        consents: [
          {
            consentId: "consent-1",
            accounts: [
              createAccount(
                "account-old",
                new Date("2025-02-10T00:00:00Z"),
                new Date("2025-02-09T00:00:00Z")
              ),
              createAccount(
                "account-new",
                new Date("2025-02-01T00:00:00Z"),
                new Date("2025-02-01T00:00:00Z")
              ),
              createAccount("account-null", null, new Date("2025-01-01T00:00:00Z")),
            ],
            creditCards: [],
          },
        ],
      },
    ]);

    prisma.transaction.createMany.mockResolvedValue({ count: 0 });
    prisma.account.update.mockResolvedValue({});
    prisma.creditCardBill.createMany.mockResolvedValue({ count: 0 });
    prisma.creditCardTransaction.createMany.mockResolvedValue({ count: 0 });
    prisma.creditCard.update.mockResolvedValue({});
    prisma.unifiedTransactions.groupBy.mockResolvedValue([]);

    mockAccountsApi.getTransactionsCurrent.mockImplementation(
      (_, accountId: string) =>
        Promise.resolve({ data: transactionsByAccount[accountId] ?? [] })
    );
    mockSyncNewUnified.mockResolvedValue({ totalProcessed: 0 });
    inngest.send.mockResolvedValue(undefined);
  });

  it("advances account cursors only when newer transactions arrive", async () => {
    const summary = await performDailyTransactionSync();

    expect(summary.accounts.total).toBe(3);
    expect(summary.accounts.failed).toBe(0);
    expect(summary.accounts.successful).toBe(3);

    const updates = new Map<string, Record<string, unknown>>();
    prisma.account.update.mock.calls.forEach(([params]) => {
      const where = (params as { where: { accountId: string } }).where;
      updates.set(where.accountId, (params as { data: Record<string, unknown> }).data);
    });

    expect(updates.get("account-old")).not.toHaveProperty("lastTransactionUpdate");
    expect(updates.get("account-old")).toHaveProperty("lastTransactionSync");

    expect(updates.get("account-new")).toHaveProperty("lastTransactionUpdate");
    expect((updates.get("account-new")!.lastTransactionUpdate as Date).toISOString()).toBe(
      "2025-02-20T00:00:00.000Z"
    );

    expect(updates.get("account-null")).toHaveProperty("lastTransactionUpdate");
    expect((updates.get("account-null")!.lastTransactionUpdate as Date).toISOString()).toBe(
      "2025-02-18T00:00:00.000Z"
    );
  });
});

function createAccount(
  accountId: string,
  lastUpdate: Date | null,
  lastSync: Date | null
): SyncAccount {
  return {
    accountId,
    lastTransactionUpdate: lastUpdate,
    lastTransactionSync: lastSync,
  };
}

function buildTransaction(transactionId: string, transactionDateTime: string) {
  return {
    transactionId,
    transactionName: `tx-${transactionId}`,
    transactionAmount: { amount: "10.00", currency: "BRL" },
    transactionDateTime,
    creditDebitType: "DEBIT",
    completedAuthorisedPaymentType: "COMPLETED",
    type: "PAYMENT",
    partieCnpjCpf: null,
    partiePersonType: "PESSOA_FISICA",
    partieCompeCode: "0001",
    partieBranchCode: "1234",
    partieNumber: "0001",
    partieCheckDigit: "5",
  };
}
