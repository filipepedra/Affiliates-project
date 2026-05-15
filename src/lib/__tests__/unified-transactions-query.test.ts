/** @jest-environment node */

import {
  fetchUnifiedTransactions,
  parseUnifiedTransactionsQuery,
} from "@/lib/unified-transactions";
import { prisma } from "@/lib/prisma";
import * as internalGroupTransfer from "@/lib/expense-splitting/internal-group-transfer";

jest.mock("@/lib/prisma", () => {
  const findMany = jest.fn();
  const findUnique = jest.fn();
  const groupBy = jest.fn();
  const findManyUserAccountAccess = jest.fn();
  const findManyCreditCard = jest.fn();
  const count = jest.fn();
  const findFirstSplitBalanceCheckpoint = jest.fn();
  return {
    prisma: {
      user: { findUnique },
      unifiedTransactions: { findMany, groupBy, count },
      userAccountAccess: { findMany: findManyUserAccountAccess },
      creditCard: { findMany: findManyCreditCard },
      splitBalanceCheckpoint: { findFirst: findFirstSplitBalanceCheckpoint },
    },
  };
});

jest.mock("@/lib/expense-splitting/internal-group-transfer", () => ({
  buildActiveGroupMembersByCpf: jest.fn(),
  findInternalGroupTransferMatches: jest.fn(),
}));

const mockPrisma = prisma as unknown as {
  user: { findUnique: jest.Mock };
  unifiedTransactions: {
    findMany: jest.Mock;
    groupBy: jest.Mock;
    count: jest.Mock;
  };
  userAccountAccess: { findMany: jest.Mock };
  creditCard: { findMany: jest.Mock };
  splitBalanceCheckpoint: { findFirst: jest.Mock };
};

const buildUnifiedTransactionRow = (
  overrides: Record<string, unknown> = {}
) => ({
  id: overrides.id ?? "txn-1",
  transactionId: overrides.transactionId ?? "txn-1",
  userId: overrides.userId ?? "user-1",
  transactionName: overrides.transactionName ?? "Transaction",
  amount: overrides.amount ?? 100,
  brazilianAmount: overrides.brazilianAmount ?? 100,
  transactionDate:
    overrides.transactionDate ?? new Date("2025-12-21T00:00:00.000Z"),
  transactionDateTime:
    overrides.transactionDateTime ?? new Date("2025-12-21T10:00:00.000Z"),
  category: overrides.category ?? "Food",
  creditDebitType: overrides.creditDebitType ?? "DEBITO",
  transactionType: overrides.transactionType ?? "PIX",
  sourceType: overrides.sourceType ?? "account",
  paymentType: overrides.paymentType ?? "PIX",
  currency: overrides.currency ?? "BRL",
  accountId: overrides.accountId ?? "account-1",
  partieCnpjCpf: overrides.partieCnpjCpf ?? null,
});

describe("parseUnifiedTransactionsQuery", () => {
  it("returns error when eligibleOnly is set without type", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
      eligibleOnly: "1",
    });

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.status).toBe(400);
      expect(result.error.message).toContain("type=DEBITO ou type=CREDITO");
    }
  });

  it("returns error when days is invalid", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
      days: "0",
    });

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.status).toBe(400);
    }
  });

  it("returns error when days exceeds the maximum window", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
      days: "731",
    });

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.status).toBe(400);
      expect(result.error.message).toContain("730");
    }
  });

  it("caps limit at 500", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
      limit: "999999",
    });

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.params.limit).toBe(500);
    }
  });

  it("parses excludeInternalGroupTransfers boolean flag", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
      type: "DEBITO",
      excludeInternalGroupTransfers: "1",
    });

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.params.excludeInternalGroupTransfers).toBe(true);
    }
  });

  it("returns error for invalid excludeRegisteredSettlements flag", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
      type: "DEBITO",
      excludeRegisteredSettlements: "maybe",
    });

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.status).toBe(400);
      expect(result.error.message).toBe(
        "Parâmetro 'excludeRegisteredSettlements' inválido"
      );
    }
  });

  it("parses includeInstallments boolean flag", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
      type: "DEBITO",
      includeInstallments: "1",
    });

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.params.includeInstallments).toBe(true);
    }
  });

  it("parses sourceType, accountIds and cursor for transactions view", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
      sourceType: "account",
      limit: "20",
      cursor: "cursor-1",
    });
    searchParams.append("accountIds[]", "account-1");
    searchParams.append("accountIds[]", "account-2");

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.params.sourceType).toBe("account");
      expect(result.params.accountIds).toEqual(["account-1", "account-2"]);
      expect(result.params.cursor).toBe("cursor-1");
    }
  });

  it("returns error when cursor exceeds the supported byte limit", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
      cursor: "x".repeat(501),
    });

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.status).toBe(400);
      expect(result.error.message).toContain("cursor");
      expect(result.error.message).toContain("500");
    }
  });

  it("returns error when accountIds[] exceeds the hard limit", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
    });

    Array.from({ length: 51 }, (_, index) => {
      searchParams.append("accountIds[]", `account-${index + 1}`);
    });

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.status).toBe(400);
      expect(result.error.message).toContain("accountIds[]");
      expect(result.error.message).toContain("50");
    }
  });

  it("returns error when an accountIds[] value exceeds the byte limit", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
    });
    searchParams.append("accountIds[]", "a".repeat(257));

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.status).toBe(400);
      expect(result.error.message).toContain("accountIds[]");
      expect(result.error.message).toContain("256");
    }
  });

  it("parses statementMode with creditCardAccountIds[]", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
      statementMode: "1",
      skipTotalCount: "1",
      knownTotalTransactions: "42",
    });
    searchParams.append("creditCardAccountIds[]", "card-123");
    searchParams.append("creditCardAccountIds[]", "card-456");

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.params.statementMode).toBe(true);
      expect(result.params.creditCardAccountId).toBe("card-123");
      expect(result.params.creditCardAccountIds).toEqual([
        "card-123",
        "card-456",
      ]);
      expect(result.params.skipTotalCount).toBe(true);
      expect(result.params.knownTotalTransactions).toBe(42);
    }
  });

  it("returns error when creditCardAccountIds[] exceeds the hard limit", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
      statementMode: "1",
    });

    Array.from({ length: 51 }, (_, index) => {
      searchParams.append("creditCardAccountIds[]", `card-${index + 1}`);
    });

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.status).toBe(400);
      expect(result.error.message).toContain("creditCardAccountIds[]");
      expect(result.error.message).toContain("50");
    }
  });

  it("keeps backward compatibility for statementMode and creditCardAccountId", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
      statementMode: "1",
      creditCardAccountId: "card-123",
    });

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.params.statementMode).toBe(true);
      expect(result.params.creditCardAccountId).toBe("card-123");
      expect(result.params.creditCardAccountIds).toEqual(["card-123"]);
    }
  });

  it("returns error when statementMode is set without card ids", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
      statementMode: "1",
    });

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.status).toBe(400);
      expect(result.error.message).toContain("creditCardAccountId");
    }
  });

  it("returns error when knownTotalTransactions is invalid", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
      knownTotalTransactions: "-1",
    });

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toContain("knownTotalTransactions");
    }
  });

  it("returns error when category or groupId exceeds the byte limit", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
      category: "c".repeat(257),
      groupId: "g".repeat(257),
    });

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.status).toBe(400);
      expect(result.error.message).toContain("category");
    }
  });

  it("parses cursor for transactions view", () => {
    const searchParams = new URLSearchParams({
      view: "transactions",
      cursor: "cursor-123",
    });

    const result = parseUnifiedTransactionsQuery(searchParams);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.params.cursor).toBe("cursor-123");
    }
  });
});

describe("fetchUnifiedTransactions with eligibleOnly and days", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2025-12-21T12:00:00.000Z"));
    mockPrisma.unifiedTransactions.groupBy.mockResolvedValue([]);
    mockPrisma.unifiedTransactions.count.mockResolvedValue(0);
    mockPrisma.splitBalanceCheckpoint.findFirst.mockResolvedValue(null);
    mockPrisma.creditCard.findMany.mockImplementation(
      async ({
        where,
      }: {
        where?: { creditCardAccountId?: { in?: string[] } };
      }) =>
        (where?.creditCardAccountId?.in ?? []).map(creditCardAccountId => ({
          creditCardAccountId,
        }))
    );
    mockPrisma.userAccountAccess.findMany.mockImplementation(
      async ({ where }: { where?: { accountDbId?: { in?: string[] } } }) =>
        (where?.accountDbId?.in ?? []).map(accountDbId => ({ accountDbId }))
    );
    (
      internalGroupTransfer.buildActiveGroupMembersByCpf as jest.Mock
    ).mockResolvedValue(new Map());
    (
      internalGroupTransfer.findInternalGroupTransferMatches as jest.Mock
    ).mockReturnValue(new Map());
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("applies eligibility and date filters for transactions view", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([]);

    await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      creditDebitType: "DEBITO",
      eligibleOnly: true,
      days: 30,
      limit: 10,
    });

    const call = mockPrisma.unifiedTransactions.findMany.mock.calls[0][0];
    const where = call.where;

    expect(where.creditDebitType).toBe("DEBITO");
    expect(where.isInstallment).toBe(false);
    expect(where.isBillPayment).toBe(false);
    expect(where.isInvestment).toBe(false);
    expect(where.transactionDate?.gte).toEqual(
      new Date("2025-11-21T12:00:00.000Z")
    );
  });

  it("keeps credit transactions eligible when requested", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([]);

    await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      creditDebitType: "CREDITO",
      eligibleOnly: true,
      limit: 10,
    });

    const call = mockPrisma.unifiedTransactions.findMany.mock.calls[0][0];
    const where = call.where;

    expect(where.creditDebitType).toBe("CREDITO");
    expect(where.isInstallment).toBe(false);
    expect(where.isBillPayment).toBe(false);
    expect(where.isInvestment).toBe(false);
  });

  it("returns pagination data for multi-card statement transactions", async () => {
    mockPrisma.unifiedTransactions.count.mockResolvedValue(3);
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([
      {
        id: "tx-3",
        transactionId: "tx-3",
        userId: "user-1",
        transactionName: "Compra 3",
        amount: 30,
        brazilianAmount: 30,
        transactionDate: new Date("2025-12-21T10:00:00.000Z"),
        transactionDateTime: new Date("2025-12-21T10:00:00.000Z"),
        category: "Compras",
        creditDebitType: "DEBITO",
        transactionType: "COMPRA",
        sourceType: "credit_card",
        paymentType: "A_VISTA",
        currency: "BRL",
        accountId: "card-2",
        partieCnpjCpf: null,
        chargeNumber: null,
        chargeIdentificator: null,
      },
      {
        id: "tx-2",
        transactionId: "tx-2",
        userId: "user-1",
        transactionName: "Compra 2",
        amount: 20,
        brazilianAmount: 20,
        transactionDate: new Date("2025-12-20T10:00:00.000Z"),
        transactionDateTime: new Date("2025-12-20T10:00:00.000Z"),
        category: "Compras",
        creditDebitType: "DEBITO",
        transactionType: "COMPRA",
        sourceType: "credit_card",
        paymentType: "A_VISTA",
        currency: "BRL",
        accountId: "card-1",
        partieCnpjCpf: null,
        chargeNumber: null,
        chargeIdentificator: null,
      },
      {
        id: "tx-1",
        transactionId: "tx-1",
        userId: "user-1",
        transactionName: "Compra 1",
        amount: 10,
        brazilianAmount: 10,
        transactionDate: new Date("2025-12-19T10:00:00.000Z"),
        transactionDateTime: new Date("2025-12-19T10:00:00.000Z"),
        category: "Compras",
        creditDebitType: "DEBITO",
        transactionType: "COMPRA",
        sourceType: "credit_card",
        paymentType: "A_VISTA",
        currency: "BRL",
        accountId: "card-1",
        partieCnpjCpf: null,
        chargeNumber: null,
        chargeIdentificator: null,
      },
    ]);

    const result = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      creditCardAccountIds: ["card-1", "card-2"],
      statementMode: true,
      limit: 2,
    });

    expect(result.view).toBe("transactions");
    if (result.view === "transactions") {
      expect(result.data.transactions).toHaveLength(2);
      expect(result.data.totalTransactions).toBe(3);
      expect(result.data.pagination.hasMore).toBe(true);
      expect(result.data.pagination.nextCursor).toEqual(expect.any(String));
    }
  });

  it("keeps statement-mode filters even when generic transaction filters are provided", async () => {
    mockPrisma.unifiedTransactions.count.mockResolvedValue(0);
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([]);

    await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      statementMode: true,
      creditCardAccountIds: ["card-123", "card-456"],
      sourceType: "account",
      accountIds: ["account-1", "account-2"],
      limit: 10,
    });

    const call = mockPrisma.unifiedTransactions.findMany.mock.calls[0][0];
    expect(call.where.sourceType).toBe("credit_card");
    expect(call.where.accountId).toEqual({
      in: ["card-123", "card-456"],
    });
  });

  it("reuses a known total on cursor pagination when skipTotalCount is enabled", async () => {
    mockPrisma.unifiedTransactions.count.mockResolvedValue(999);
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([
      buildUnifiedTransactionRow({
        id: "txn-2",
        transactionId: "txn-2",
        sourceType: "credit_card",
        accountId: "card-1",
        transactionDate: new Date("2025-12-20T00:00:00.000Z"),
      }),
      buildUnifiedTransactionRow({
        id: "txn-1",
        transactionId: "txn-1",
        sourceType: "credit_card",
        accountId: "card-1",
        transactionDate: new Date("2025-12-19T00:00:00.000Z"),
      }),
    ]);

    const result = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      statementMode: true,
      creditCardAccountId: "card-1",
      cursor: Buffer.from(
        JSON.stringify({
          transactionDate: "2025-12-21T00:00:00.000Z",
          id: "txn-3",
        })
      ).toString("base64url"),
      skipTotalCount: true,
      knownTotalTransactions: 12,
      limit: 10,
    });

    if (result.view !== "transactions") {
      throw new Error("Expected transactions view");
    }

    expect(result.data.totalTransactions).toBe(12);
    expect(mockPrisma.unifiedTransactions.count).not.toHaveBeenCalled();
  });

  it("skips the first-page count when skipTotalCount is enabled", async () => {
    mockPrisma.unifiedTransactions.count.mockResolvedValue(999);
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([
      buildUnifiedTransactionRow({
        id: "txn-2",
        transactionId: "txn-2",
        sourceType: "credit_card",
        accountId: "card-1",
        transactionDate: new Date("2025-12-20T00:00:00.000Z"),
      }),
      buildUnifiedTransactionRow({
        id: "txn-1",
        transactionId: "txn-1",
        sourceType: "credit_card",
        accountId: "card-1",
        transactionDate: new Date("2025-12-19T00:00:00.000Z"),
      }),
    ]);

    const result = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      statementMode: true,
      creditCardAccountId: "card-1",
      skipTotalCount: true,
      limit: 10,
    });

    if (result.view !== "transactions") {
      throw new Error("Expected transactions view");
    }

    expect(result.data.totalTransactions).toBeUndefined();
    expect(mockPrisma.unifiedTransactions.count).not.toHaveBeenCalled();
  });

  it("returns 400 when cursor is malformed", async () => {
    await expect(
      fetchUnifiedTransactions({
        userId: "user-1",
        view: "transactions",
        creditCardAccountId: "card-1",
        statementMode: true,
        cursor: "not-base64",
      })
    ).rejects.toMatchObject({
      message: "Cursor inválido",
      status: 400,
    });
  });

  it("excludes installments by default when eligibleOnly is set and includeInstallments is not passed", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([]);

    await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      creditDebitType: "DEBITO",
      eligibleOnly: true,
      limit: 10,
    });

    const call = mockPrisma.unifiedTransactions.findMany.mock.calls[0][0];
    expect(call.where.isInstallment).toBe(false);
  });

  it("excludes registered settlements from expense queries", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([]);

    await fetchUnifiedTransactions({
      userId: "user-1",
      view: "summary",
      creditDebitType: "DEBITO",
      excludeRegisteredSettlements: true,
    });

    const call = mockPrisma.unifiedTransactions.findMany.mock.calls[0][0];
    expect(call.where.splitSettlement).toBeNull();
  });

  it("uses the user's custom monthStartDay to shift summary windows", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ monthStartDay: 15 });
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([]);

    await fetchUnifiedTransactions({
      userId: "user-1",
      view: "summary",
      creditDebitType: "DEBITO",
    });

    const call = mockPrisma.unifiedTransactions.findMany.mock.calls[0][0];
    expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: "user-1" },
      select: { monthStartDay: true },
    });
    expect(call.where.transactionDate.gte).toEqual(
      new Date("2025-07-15T03:00:00.000Z")
    );
    expect(call.where.transactionDate.lte).toEqual(
      new Date("2026-01-15T02:59:59.999Z")
    );
  });

  it("uses a provided monthStartDay without querying prisma.user", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([]);

    await fetchUnifiedTransactions({
      userId: "user-1",
      view: "summary",
      creditDebitType: "DEBITO",
      monthStartDay: 15,
    });

    expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("keeps eligible group transactions on the capped history window even when a checkpoint exists", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([]);
    mockPrisma.splitBalanceCheckpoint.findFirst.mockResolvedValue({
      createdAt: new Date("2025-12-10T12:00:00.000Z"),
    });

    await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      creditDebitType: "DEBITO",
      eligibleOnly: true,
      groupId: "group-1",
      days: 30,
      limit: 10,
    });

    const call = mockPrisma.unifiedTransactions.findMany.mock.calls[0][0];
    const where = call.where;

    expect(where.transactionDateTime?.gte).toEqual(
      new Date("2025-11-21T12:00:00.000Z")
    );
    expect(where.transactionDate).toBeUndefined();
  });

  it("falls back to 90 days for eligible group transactions when no checkpoint exists", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([]);

    await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      creditDebitType: "DEBITO",
      eligibleOnly: true,
      groupId: "group-1",
      limit: 10,
    });

    const call = mockPrisma.unifiedTransactions.findMany.mock.calls[0][0];
    const where = call.where;

    expect(where.transactionDateTime?.gte).toEqual(
      new Date("2025-09-22T12:00:00.000Z")
    );
    expect(where.transactionDate).toBeUndefined();
  });

  it("filters transactions by account ids and returns paginated cursors", async () => {
    mockPrisma.unifiedTransactions.count
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(3);
    mockPrisma.unifiedTransactions.findMany
      .mockResolvedValueOnce([
        buildUnifiedTransactionRow({
          id: "txn-3",
          transactionId: "txn-3",
          transactionDate: new Date("2025-12-21T00:00:00.000Z"),
          accountId: "account-1",
        }),
        buildUnifiedTransactionRow({
          id: "txn-2",
          transactionId: "txn-2",
          transactionDate: new Date("2025-12-20T00:00:00.000Z"),
          accountId: "account-2",
        }),
        buildUnifiedTransactionRow({
          id: "txn-1",
          transactionId: "txn-1",
          transactionDate: new Date("2025-12-19T00:00:00.000Z"),
          accountId: "account-1",
        }),
      ])
      .mockResolvedValueOnce([
        buildUnifiedTransactionRow({
          id: "txn-1",
          transactionId: "txn-1",
          transactionDate: new Date("2025-12-19T00:00:00.000Z"),
          accountId: "account-1",
        }),
      ]);

    const page1 = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      sourceType: "account",
      accountIds: ["account-1", "account-2"],
      limit: 2,
    });

    expect(mockPrisma.unifiedTransactions.findMany.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        take: 3,
        orderBy: [{ transactionDate: "desc" }, { id: "desc" }],
      })
    );
    expect(
      mockPrisma.unifiedTransactions.findMany.mock.calls[0][0].where
    ).toEqual(
      expect.objectContaining({
        sourceType: "account",
        accountDbId: { in: ["account-1", "account-2"] },
      })
    );

    expect(page1.view).toBe("transactions");
    if (page1.view !== "transactions") {
      throw new Error("Expected transactions view");
    }

    expect(page1.data.transactions).toHaveLength(2);
    expect(page1.data.transactions[0]?.category).toBe("Food");
    expect(page1.data.totalTransactions).toBe(3);
    expect(page1.data.pagination.hasMore).toBe(true);
    expect(page1.data.pagination.nextCursor).toEqual(expect.any(String));

    const page2 = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      sourceType: "account",
      accountIds: ["account-1", "account-2"],
      limit: 2,
      cursor: page1.data.pagination.nextCursor ?? undefined,
    });

    expect(
      mockPrisma.unifiedTransactions.findMany.mock.calls[1][0].where.AND
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          OR: expect.any(Array),
        }),
      ])
    );
    expect(page2.view).toBe("transactions");
    if (page2.view !== "transactions") {
      throw new Error("Expected transactions view");
    }
    expect(page2.data.transactions).toHaveLength(1);
    expect(page2.data.totalTransactions).toBe(3);
    expect(page2.data.pagination.hasMore).toBe(false);
    expect(page2.data.pagination.nextCursor).toBeNull();
    expect(
      mockPrisma.unifiedTransactions.count.mock.calls[1][0].where.AND
    ).toBeUndefined();
  });

  it("intersects requested account ids with accessible account ids", async () => {
    mockPrisma.userAccountAccess.findMany.mockResolvedValue([
      { accountDbId: "account-1" },
    ]);
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([]);

    await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      sourceType: "account",
      accountIds: ["account-1", "account-2"],
      limit: 10,
    });

    expect(mockPrisma.userAccountAccess.findMany).toHaveBeenCalledWith({
      where: {
        userId: "user-1",
        accountDbId: {
          in: ["account-1", "account-2"],
        },
        consent: {
          status: "AUTHORISED",
        },
      },
      select: {
        accountDbId: true,
      },
    });
    expect(
      mockPrisma.unifiedTransactions.findMany.mock.calls[0][0].where
    ).toEqual(
      expect.objectContaining({
        accountDbId: { in: ["account-1"] },
      })
    );
  });

  it("returns 400 when requested accountIds[] are not accessible", async () => {
    mockPrisma.userAccountAccess.findMany.mockResolvedValue([]);

    await expect(
      fetchUnifiedTransactions({
        userId: "user-1",
        view: "transactions",
        sourceType: "account",
        accountIds: ["account-1"],
        limit: 10,
      })
    ).rejects.toMatchObject({
      message: "Parâmetro 'accountIds[]' inválido",
      status: 400,
    });

    expect(mockPrisma.unifiedTransactions.findMany).not.toHaveBeenCalled();
  });

  it("returns a 400 error for malformed cursors", async () => {
    await expect(
      fetchUnifiedTransactions({
        userId: "user-1",
        view: "transactions",
        sourceType: "account",
        cursor: "not-a-valid-cursor",
      })
    ).rejects.toMatchObject({
      message: "Cursor inválido",
      status: 400,
    });
  });

  it("filters internal transfers for group eligible DEBITO when explicitly requested", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([
      {
        id: "tx-internal",
        userId: "user-1",
        transactionName: "PIX para membro",
        amount: 10,
        brazilianAmount: 10,
        transactionDate: new Date("2025-12-10T00:00:00.000Z"),
        transactionDateTime: new Date("2025-12-10T12:00:00.000Z"),
        category: "Outros",
        creditDebitType: "DEBITO",
        transactionType: "PIX",
        sourceType: "account",
        paymentType: "PIX",
        currency: "BRL",
        accountId: null,
        partieCnpjCpf: "12345678901",
      },
      {
        id: "tx-external",
        userId: "user-1",
        transactionName: "PIX para externo",
        amount: 20,
        brazilianAmount: 20,
        transactionDate: new Date("2025-12-11T00:00:00.000Z"),
        transactionDateTime: new Date("2025-12-11T12:00:00.000Z"),
        category: "Outros",
        creditDebitType: "DEBITO",
        transactionType: "PIX",
        sourceType: "account",
        paymentType: "PIX",
        currency: "BRL",
        accountId: null,
        partieCnpjCpf: "10987654321",
      },
    ]);
    (
      internalGroupTransfer.buildActiveGroupMembersByCpf as jest.Mock
    ).mockResolvedValue(new Map([["12345678901", [{ userId: "member-1" }]]]));
    (
      internalGroupTransfer.findInternalGroupTransferMatches as jest.Mock
    ).mockReturnValue(new Map([["tx-internal", { userId: "member-1" }]]));

    const result = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      creditDebitType: "DEBITO",
      eligibleOnly: true,
      groupId: "group-1",
      excludeInternalGroupTransfers: true,
      limit: 10,
    });

    expect(
      internalGroupTransfer.buildActiveGroupMembersByCpf
    ).toHaveBeenCalledWith("group-1");
    expect(
      internalGroupTransfer.findInternalGroupTransferMatches
    ).toHaveBeenCalled();
    expect(result.view).toBe("transactions");
    if (result.view === "transactions") {
      expect(result.data.transactions).toHaveLength(1);
      expect(result.data.transactions[0].id).toBe("tx-external");
      expect(result.data.totalTransactions).toBe(1);
    }
  });

  it("keeps totalTransactions stable across paginated internal-transfer-filtered responses", async () => {
    mockPrisma.unifiedTransactions.findMany
      .mockResolvedValueOnce([
        buildUnifiedTransactionRow({
          id: "tx-internal-page",
          transactionId: "tx-internal-page",
          transactionDate: new Date("2025-12-12T00:00:00.000Z"),
          transactionDateTime: new Date("2025-12-12T12:00:00.000Z"),
          creditDebitType: "DEBITO",
          sourceType: "account",
          paymentType: "PIX",
          partieCnpjCpf: "11111111111",
        }),
        buildUnifiedTransactionRow({
          id: "tx-page-1",
          transactionId: "tx-page-1",
          transactionDate: new Date("2025-12-11T00:00:00.000Z"),
          transactionDateTime: new Date("2025-12-11T12:00:00.000Z"),
          creditDebitType: "DEBITO",
          sourceType: "account",
          paymentType: "PIX",
          partieCnpjCpf: "22222222222",
        }),
        buildUnifiedTransactionRow({
          id: "tx-page-2",
          transactionId: "tx-page-2",
          transactionDate: new Date("2025-12-10T00:00:00.000Z"),
          transactionDateTime: new Date("2025-12-10T12:00:00.000Z"),
          creditDebitType: "DEBITO",
          sourceType: "account",
          paymentType: "PIX",
          partieCnpjCpf: "33333333333",
        }),
        buildUnifiedTransactionRow({
          id: "tx-page-3",
          transactionId: "tx-page-3",
          transactionDate: new Date("2025-12-09T00:00:00.000Z"),
          transactionDateTime: new Date("2025-12-09T12:00:00.000Z"),
          creditDebitType: "DEBITO",
          sourceType: "account",
          paymentType: "PIX",
          partieCnpjCpf: "44444444444",
        }),
      ])
      .mockResolvedValueOnce([
        buildUnifiedTransactionRow({
          id: "tx-internal-page",
          transactionId: "tx-internal-page",
          transactionDate: new Date("2025-12-12T00:00:00.000Z"),
          transactionDateTime: new Date("2025-12-12T12:00:00.000Z"),
          creditDebitType: "DEBITO",
          sourceType: "account",
          paymentType: "PIX",
          partieCnpjCpf: "11111111111",
        }),
        buildUnifiedTransactionRow({
          id: "tx-page-1",
          transactionId: "tx-page-1",
          transactionDate: new Date("2025-12-11T00:00:00.000Z"),
          transactionDateTime: new Date("2025-12-11T12:00:00.000Z"),
          creditDebitType: "DEBITO",
          sourceType: "account",
          paymentType: "PIX",
          partieCnpjCpf: "22222222222",
        }),
        buildUnifiedTransactionRow({
          id: "tx-page-2",
          transactionId: "tx-page-2",
          transactionDate: new Date("2025-12-10T00:00:00.000Z"),
          transactionDateTime: new Date("2025-12-10T12:00:00.000Z"),
          creditDebitType: "DEBITO",
          sourceType: "account",
          paymentType: "PIX",
          partieCnpjCpf: "33333333333",
        }),
        buildUnifiedTransactionRow({
          id: "tx-page-3",
          transactionId: "tx-page-3",
          transactionDate: new Date("2025-12-09T00:00:00.000Z"),
          transactionDateTime: new Date("2025-12-09T12:00:00.000Z"),
          creditDebitType: "DEBITO",
          sourceType: "account",
          paymentType: "PIX",
          partieCnpjCpf: "44444444444",
        }),
      ])
      .mockResolvedValueOnce([
        buildUnifiedTransactionRow({
          id: "tx-page-3",
          transactionId: "tx-page-3",
          transactionDate: new Date("2025-12-09T00:00:00.000Z"),
          transactionDateTime: new Date("2025-12-09T12:00:00.000Z"),
          creditDebitType: "DEBITO",
          sourceType: "account",
          paymentType: "PIX",
          partieCnpjCpf: "44444444444",
        }),
      ])
      .mockResolvedValueOnce([
        buildUnifiedTransactionRow({
          id: "tx-internal-page",
          transactionId: "tx-internal-page",
          transactionDate: new Date("2025-12-12T00:00:00.000Z"),
          transactionDateTime: new Date("2025-12-12T12:00:00.000Z"),
          creditDebitType: "DEBITO",
          sourceType: "account",
          paymentType: "PIX",
          partieCnpjCpf: "11111111111",
        }),
        buildUnifiedTransactionRow({
          id: "tx-page-1",
          transactionId: "tx-page-1",
          transactionDate: new Date("2025-12-11T00:00:00.000Z"),
          transactionDateTime: new Date("2025-12-11T12:00:00.000Z"),
          creditDebitType: "DEBITO",
          sourceType: "account",
          paymentType: "PIX",
          partieCnpjCpf: "22222222222",
        }),
        buildUnifiedTransactionRow({
          id: "tx-page-2",
          transactionId: "tx-page-2",
          transactionDate: new Date("2025-12-10T00:00:00.000Z"),
          transactionDateTime: new Date("2025-12-10T12:00:00.000Z"),
          creditDebitType: "DEBITO",
          sourceType: "account",
          paymentType: "PIX",
          partieCnpjCpf: "33333333333",
        }),
        buildUnifiedTransactionRow({
          id: "tx-page-3",
          transactionId: "tx-page-3",
          transactionDate: new Date("2025-12-09T00:00:00.000Z"),
          transactionDateTime: new Date("2025-12-09T12:00:00.000Z"),
          creditDebitType: "DEBITO",
          sourceType: "account",
          paymentType: "PIX",
          partieCnpjCpf: "44444444444",
        }),
      ]);
    (
      internalGroupTransfer.buildActiveGroupMembersByCpf as jest.Mock
    ).mockResolvedValue(new Map([["11111111111", [{ userId: "member-1" }]]]));
    (
      internalGroupTransfer.findInternalGroupTransferMatches as jest.Mock
    ).mockImplementation(
      ({ transactions }: { transactions: Array<{ id: string }> }) =>
        new Map(
          transactions
            .filter(transaction => transaction.id === "tx-internal-page")
            .map(transaction => [transaction.id, { userId: "member-1" }])
        )
    );

    const page1 = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      creditDebitType: "DEBITO",
      eligibleOnly: true,
      groupId: "group-1",
      excludeInternalGroupTransfers: true,
      limit: 2,
    });

    expect(page1.view).toBe("transactions");
    if (page1.view !== "transactions") {
      throw new Error("Expected transactions view");
    }

    expect(page1.data.transactions.map(transaction => transaction.id)).toEqual([
      "tx-page-1",
      "tx-page-2",
    ]);
    expect(page1.data.totalTransactions).toBe(3);
    expect(page1.data.pagination.hasMore).toBe(true);

    const page2 = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      creditDebitType: "DEBITO",
      eligibleOnly: true,
      groupId: "group-1",
      excludeInternalGroupTransfers: true,
      limit: 2,
      cursor: page1.data.pagination.nextCursor ?? undefined,
    });

    expect(page2.view).toBe("transactions");
    if (page2.view !== "transactions") {
      throw new Error("Expected transactions view");
    }

    expect(page2.data.transactions.map(transaction => transaction.id)).toEqual([
      "tx-page-3",
    ]);
    expect(page2.data.totalTransactions).toBe(3);
    expect(page2.data.pagination.hasMore).toBe(false);
  });

  it("skips the second internal-transfer scan when skipTotalCount is enabled", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([
      buildUnifiedTransactionRow({
        id: "tx-external",
        transactionId: "tx-external",
        transactionDate: new Date("2025-12-11T00:00:00.000Z"),
        transactionDateTime: new Date("2025-12-11T12:00:00.000Z"),
        creditDebitType: "DEBITO",
        sourceType: "account",
        paymentType: "PIX",
        partieCnpjCpf: "10987654321",
      }),
    ]);
    (
      internalGroupTransfer.buildActiveGroupMembersByCpf as jest.Mock
    ).mockResolvedValue(new Map([["12345678901", [{ userId: "member-1" }]]]));

    const result = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      creditDebitType: "DEBITO",
      eligibleOnly: true,
      groupId: "group-1",
      excludeInternalGroupTransfers: true,
      skipTotalCount: true,
      limit: 10,
    });

    expect(result.view).toBe("transactions");
    if (result.view !== "transactions") {
      throw new Error("Expected transactions view");
    }

    expect(result.data.transactions).toHaveLength(1);
    expect(result.data.totalTransactions).toBeUndefined();
    expect(mockPrisma.unifiedTransactions.findMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.unifiedTransactions.count).not.toHaveBeenCalled();
  });

  it("does not invoke internal-transfer matcher when exclusion flag is not requested", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([
      {
        id: "tx-debito",
        userId: "user-1",
        transactionName: "PIX para membro",
        amount: 10,
        brazilianAmount: 10,
        transactionDate: new Date("2025-12-10T00:00:00.000Z"),
        transactionDateTime: new Date("2025-12-10T12:00:00.000Z"),
        category: "Outros",
        creditDebitType: "DEBITO",
        transactionType: "PIX",
        sourceType: "account",
        paymentType: "PIX",
        currency: "BRL",
        accountId: null,
        partieCnpjCpf: "12345678901",
      },
    ]);

    const result = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      creditDebitType: "DEBITO",
      eligibleOnly: true,
      groupId: "group-1",
      limit: 10,
    });

    expect(
      internalGroupTransfer.buildActiveGroupMembersByCpf
    ).not.toHaveBeenCalled();
    expect(
      internalGroupTransfer.findInternalGroupTransferMatches
    ).not.toHaveBeenCalled();
    expect(result.view).toBe("transactions");
    if (result.view === "transactions") {
      expect(result.data.transactions).toHaveLength(1);
      expect(result.data.transactions[0].id).toBe("tx-debito");
    }
  });

  it("surfaces manual transaction metadata in unified transaction reads", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([
      {
        id: "unified-manual-1",
        transactionId: "manual-origin-1",
        userId: "user-1",
        transactionName: "Despesa manual",
        amount: 33.5,
        brazilianAmount: 33.5,
        transactionDate: new Date("2025-12-09T00:00:00.000Z"),
        transactionDateTime: new Date("2025-12-09T13:00:00.000Z"),
        category: "Compras",
        creditDebitType: "DEBITO",
        transactionType: "MANUAL",
        sourceType: "manual",
        paymentType: null,
        currency: "BRL",
        accountId: null,
        partieCnpjCpf: null,
      },
    ]);

    const result = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      creditDebitType: "DEBITO",
      eligibleOnly: true,
      limit: 10,
    });

    expect(result.view).toBe("transactions");
    if (result.view !== "transactions") {
      throw new Error("Expected transactions view");
    }

    expect(result.data.transactions).toHaveLength(1);
    expect(result.data.transactions[0]).toMatchObject({
      id: "unified-manual-1",
      sourceType: "manual",
      isManual: true,
      manualTransactionId: "manual-origin-1",
    });
  });

  it("can include installment transactions when explicitly requested", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([
      {
        id: "tx-installment",
        userId: "user-1",
        transactionName: "Compra parcelada",
        amount: 100,
        brazilianAmount: 100,
        transactionDate: new Date("2025-12-12T00:00:00.000Z"),
        transactionDateTime: new Date("2025-12-12T12:00:00.000Z"),
        category: "Outros",
        creditDebitType: "CREDITO",
        transactionType: "OUTROS",
        sourceType: "credit_card",
        paymentType: null,
        currency: "BRL",
        accountId: null,
        partieCnpjCpf: null,
      },
    ]);

    const result = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      creditDebitType: "CREDITO",
      eligibleOnly: true,
      includeInstallments: true,
      limit: 10,
    });

    const call = mockPrisma.unifiedTransactions.findMany.mock.calls[0][0];
    expect(call.where.isInstallment).toBeUndefined();
    expect(result.view).toBe("transactions");
    if (result.view === "transactions") {
      expect(result.data.transactions).toHaveLength(1);
      expect(result.data.transactions[0].id).toBe("tx-installment");
    }
  });

  it("fetches additional batches when internal-transfer filtering underfills the response limit", async () => {
    const makeTx = (id: string, cpf: string) => ({
      id,
      userId: "user-1",
      transactionName: `tx-${id}`,
      amount: 10,
      brazilianAmount: 10,
      transactionDate: new Date("2025-12-10T00:00:00.000Z"),
      transactionDateTime: new Date("2025-12-10T12:00:00.000Z"),
      category: "Outros",
      creditDebitType: "DEBITO",
      transactionType: "PIX",
      sourceType: "account",
      paymentType: "PIX",
      currency: "BRL",
      accountId: null,
      partieCnpjCpf: cpf,
    });
    const internalBatch = Array.from({ length: 500 }, (_, index) =>
      makeTx(`tx-internal-${index}`, "12345678901")
    );
    const externalBatch = Array.from({ length: 10 }, (_, index) =>
      makeTx(`tx-external-${index}`, "10987654321")
    );

    mockPrisma.unifiedTransactions.findMany
      .mockResolvedValueOnce(internalBatch)
      .mockResolvedValueOnce(internalBatch)
      .mockResolvedValueOnce(externalBatch)
      .mockResolvedValueOnce(externalBatch);
    (
      internalGroupTransfer.buildActiveGroupMembersByCpf as jest.Mock
    ).mockResolvedValue(new Map([["12345678901", [{ userId: "member-1" }]]]));
    (
      internalGroupTransfer.findInternalGroupTransferMatches as jest.Mock
    ).mockImplementation(
      ({ transactions }: { transactions: Array<{ id: string }> }) => {
        const internalIds = transactions
          .filter(transaction => transaction.id.startsWith("tx-internal-"))
          .map(
            transaction => [transaction.id, { userId: "member-1" }] as const
          );
        return new Map(internalIds);
      }
    );

    const result = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      creditDebitType: "DEBITO",
      eligibleOnly: true,
      groupId: "group-1",
      excludeInternalGroupTransfers: true,
      limit: 2,
    });

    expect(mockPrisma.unifiedTransactions.findMany).toHaveBeenCalledTimes(4);
    expect(
      mockPrisma.unifiedTransactions.findMany.mock.calls[0][0]
    ).toMatchObject({
      orderBy: [{ transactionDate: "desc" }, { id: "desc" }],
    });
    expect(
      mockPrisma.unifiedTransactions.findMany.mock.calls[1][0]
    ).toMatchObject({
      orderBy: [{ transactionDate: "desc" }, { id: "desc" }],
    });
    const requestedSkips = mockPrisma.unifiedTransactions.findMany.mock.calls
      .map(([args]) => args.skip ?? 0)
      .sort((left, right) => left - right);
    expect(requestedSkips).toEqual([0, 0, 500, 1000]);
    if (result.view === "transactions") {
      expect(result.data.transactions).toHaveLength(2);
      expect(result.data.transactions[0].id).toBe("tx-external-0");
      expect(result.data.transactions[1].id).toBe("tx-external-1");
      expect(result.data.totalTransactions).toBe(10);
    }
  });

  it("includes pending null rows when filtering by Outros", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([]);

    await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      category: "Outros",
      limit: 10,
    });

    const call = mockPrisma.unifiedTransactions.findMany.mock.calls[0][0];
    const where = call.where;
    const andConditions = Array.isArray(where.AND) ? where.AND : [where.AND];
    const categoryFilter = andConditions.find(
      (condition: unknown) =>
        typeof condition === "object" && condition !== null && "OR" in condition
    );

    expect(categoryFilter).toBeDefined();
    expect(categoryFilter).toEqual({
      OR: [
        {
          category: {
            in: ["Outros"],
          },
        },
        {
          category: null,
        },
      ],
    });
  });

  it("applies statement mode filters for card statement reads", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([]);

    await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      statementMode: true,
      creditCardAccountIds: ["card-123", "card-456"],
      limit: 10,
    });

    const call = mockPrisma.unifiedTransactions.findMany.mock.calls[0][0];
    expect(call.where.sourceType).toBe("credit_card");
    expect(call.where.accountId).toEqual({
      in: ["card-123", "card-456"],
    });
    expect(call.where.transactionDate?.lte).toEqual(
      new Date("2025-12-22T02:59:59.999Z")
    );
    expect(call.orderBy).toEqual([{ transactionDate: "desc" }, { id: "desc" }]);
  });

  it("filters statement-mode card ids to the accessible credit-card set", async () => {
    mockPrisma.creditCard.findMany.mockResolvedValue([
      { creditCardAccountId: "card-456" },
    ]);
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([]);

    await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      statementMode: true,
      creditCardAccountIds: ["card-123", "card-456"],
      limit: 10,
    });

    const call = mockPrisma.unifiedTransactions.findMany.mock.calls[0][0];
    expect(call.where.accountId).toEqual({
      in: ["card-456"],
    });
  });

  it("returns 400 when all requested statement card ids are filtered out by access control", async () => {
    mockPrisma.creditCard.findMany.mockResolvedValue([]);
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([]);

    await expect(
      fetchUnifiedTransactions({
        userId: "user-1",
        view: "transactions",
        statementMode: true,
        creditCardAccountIds: ["card-123"],
        limit: 10,
      })
    ).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining("creditCardAccountId"),
    });
  });

  it("uses verified statement card ids without re-running access checks", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([]);

    await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      statementMode: true,
      creditCardAccountIds: ["card-123", "card-456"],
      verifiedCreditCardAccountIds: ["card-456"],
      limit: 10,
    });

    expect(mockPrisma.creditCard.findMany).not.toHaveBeenCalled();
    const call = mockPrisma.unifiedTransactions.findMany.mock.calls[0][0];
    expect(call.where.accountId).toEqual({
      in: ["card-456"],
    });
  });

  it("returns reliable installment labels only when grouped evidence is strong", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([
      {
        id: "tx-installment-2",
        transactionId: "source-2",
        userId: "user-1",
        transactionName: "Compra parcelada",
        amount: 100,
        brazilianAmount: 100,
        transactionDate: new Date("2025-12-12T00:00:00.000Z"),
        transactionDateTime: new Date("2025-10-12T12:00:00.000Z"),
        category: "Compras",
        creditDebitType: "DEBITO",
        transactionType: "COMPRA",
        sourceType: "credit_card",
        paymentType: "A_PRAZO",
        currency: "BRL",
        accountId: "card-1",
        partieCnpjCpf: null,
        chargeNumber: 2,
        chargeIdentificator: 999,
      },
    ]);
    mockPrisma.unifiedTransactions.groupBy.mockResolvedValue([
      {
        accountId: "card-1",
        chargeIdentificator: 999,
        _count: { id: 3 },
        _max: { chargeNumber: 6 },
      },
    ]);

    const result = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      statementMode: true,
      creditCardAccountId: "card-1",
      limit: 10,
    });

    if (result.view !== "transactions") {
      throw new Error("Expected transactions view");
    }

    expect(result.data.transactions[0]).toMatchObject({
      category: "Compras",
      installment: {
        current: 2,
        total: 6,
        label: "2/6",
      },
    });
  });

  it("falls back to Parcela N when installment denominator is not reliable", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([
      {
        id: "tx-installment-5",
        transactionId: "source-5",
        userId: "user-1",
        transactionName: "Compra parcelada",
        amount: 100,
        brazilianAmount: 100,
        transactionDate: new Date("2025-12-12T00:00:00.000Z"),
        transactionDateTime: new Date("2025-10-12T12:00:00.000Z"),
        category: "Compras",
        creditDebitType: "DEBITO",
        transactionType: "COMPRA",
        sourceType: "credit_card",
        paymentType: "A_PRAZO",
        currency: "BRL",
        accountId: "card-1",
        partieCnpjCpf: null,
        chargeNumber: 5,
        chargeIdentificator: 999,
      },
    ]);
    mockPrisma.unifiedTransactions.groupBy.mockResolvedValue([
      {
        accountId: "card-1",
        chargeIdentificator: 999,
        _count: { id: 1 },
        _max: { chargeNumber: 5 },
      },
    ]);

    const result = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      statementMode: true,
      creditCardAccountId: "card-1",
      limit: 10,
    });

    if (result.view !== "transactions") {
      throw new Error("Expected transactions view");
    }

    expect(result.data.transactions[0].installment).toEqual({
      current: 5,
      total: null,
      label: "Parcela 5",
    });
  });

  it("falls back to Parcela N when chargeIdentificator is missing", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([
      {
        id: "tx-installment-no-group",
        transactionId: "source-no-group",
        userId: "user-1",
        transactionName: "Compra parcelada",
        amount: 100,
        brazilianAmount: 100,
        transactionDate: new Date("2025-12-12T00:00:00.000Z"),
        transactionDateTime: new Date("2025-10-12T12:00:00.000Z"),
        category: "Compras",
        creditDebitType: "DEBITO",
        transactionType: "COMPRA",
        sourceType: "credit_card",
        paymentType: "A_PRAZO",
        currency: "BRL",
        accountId: "card-1",
        partieCnpjCpf: null,
        chargeNumber: 3,
        chargeIdentificator: null,
      },
    ]);

    const result = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      statementMode: true,
      creditCardAccountId: "card-1",
      limit: 10,
    });

    if (result.view !== "transactions") {
      throw new Error("Expected transactions view");
    }

    expect(mockPrisma.unifiedTransactions.groupBy).not.toHaveBeenCalled();
    expect(result.data.transactions[0].installment).toEqual({
      current: 3,
      total: null,
      label: "Parcela 3",
    });
  });

  it("keeps installment labels consistent in category view", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([
      {
        id: "tx-installment-category",
        transactionId: "source-category",
        userId: "user-1",
        transactionName: "Compra parcelada",
        amount: 100,
        brazilianAmount: 100,
        transactionDate: new Date("2025-12-12T00:00:00.000Z"),
        transactionDateTime: new Date("2025-10-12T12:00:00.000Z"),
        category: "Compras",
        creditDebitType: "DEBITO",
        transactionType: "COMPRA",
        sourceType: "credit_card",
        paymentType: "A_PRAZO",
        currency: "BRL",
        accountId: "card-1",
        partieCnpjCpf: null,
        chargeNumber: 2,
        chargeIdentificator: 999,
      },
    ]);
    mockPrisma.unifiedTransactions.groupBy.mockResolvedValue([
      {
        accountId: "card-1",
        chargeIdentificator: 999,
        _count: { id: 3 },
        _max: { chargeNumber: 6 },
      },
    ]);

    const result = await fetchUnifiedTransactions({
      userId: "user-1",
      category: "Compras",
      creditDebitType: "DEBITO",
      limit: 10,
    });

    if (result.view !== "category") {
      throw new Error("Expected category view");
    }

    expect(result.data.transactions[0].installment).toEqual({
      current: 2,
      total: 6,
      label: "2/6",
    });
  });

  it("keeps strict category filter for non-Outros categories", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([]);

    await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      category: "Restaurantes e bares",
      limit: 10,
    });

    const call = mockPrisma.unifiedTransactions.findMany.mock.calls[0][0];
    const where = call.where;
    const andConditions = Array.isArray(where.AND) ? where.AND : [where.AND];
    const categoryFilter = andConditions.find(
      (condition: unknown) =>
        typeof condition === "object" &&
        condition !== null &&
        "category" in condition
    );

    expect(categoryFilter).toBeDefined();
    expect(categoryFilter).toEqual({
      category: {
        in: ["Restaurantes e bares", "Alimentação", "Café"],
      },
    });
  });
});
