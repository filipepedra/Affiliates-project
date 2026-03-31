/** @jest-environment node */

import {
  fetchUnifiedTransactions,
  parseUnifiedTransactionsQuery,
} from "@/lib/unified-transactions";
import { prisma } from "@/lib/prisma";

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
});

describe("fetchUnifiedTransactions with eligibleOnly and days", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2025-12-21T12:00:00.000Z"));
    mockPrisma.splitBalanceCheckpoint.findFirst.mockResolvedValue(null);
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

  it("expands canonical category filters to include legacy aliases and nulls", async () => {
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
    const categoryOr = (categoryFilter as { OR: Array<unknown> }).OR;
    expect(categoryOr).toEqual(
      expect.arrayContaining([
        {
          category: {
            in: expect.arrayContaining([
              "Outros",
              "__UNCATEGORIZED__",
              "Sem categoria",
              "Serviços",
            ]),
          },
        },
        { category: null },
      ])
    );
  });
});
