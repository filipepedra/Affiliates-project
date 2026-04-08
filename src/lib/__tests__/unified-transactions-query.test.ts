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
  const findFirstSplitBalanceCheckpoint = jest.fn();
  return {
    prisma: {
      user: { findUnique },
      unifiedTransactions: { findMany },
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
  unifiedTransactions: { findMany: jest.Mock };
  splitBalanceCheckpoint: { findFirst: jest.Mock };
};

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
});

describe("fetchUnifiedTransactions with eligibleOnly and days", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2025-12-21T12:00:00.000Z"));
    mockPrisma.splitBalanceCheckpoint.findFirst.mockResolvedValue(null);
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

    expect(mockPrisma.unifiedTransactions.findMany).toHaveBeenCalledTimes(2);
    expect(
      mockPrisma.unifiedTransactions.findMany.mock.calls[0][0]
    ).toMatchObject({
      orderBy: [{ transactionDate: "desc" }, { id: "desc" }],
    });
    expect(
      mockPrisma.unifiedTransactions.findMany.mock.calls[1][0]
    ).toMatchObject({
      orderBy: [{ transactionDate: "desc" }, { id: "desc" }],
      skip: 500,
    });
    if (result.view === "transactions") {
      expect(result.data.transactions).toHaveLength(2);
      expect(result.data.transactions[0].id).toBe("tx-external-0");
      expect(result.data.transactions[1].id).toBe("tx-external-1");
      expect(result.data.totalTransactions).toBe(2);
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
