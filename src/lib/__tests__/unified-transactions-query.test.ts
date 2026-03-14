/** @jest-environment node */

import {
  fetchUnifiedTransactions,
  parseUnifiedTransactionsQuery,
} from "@/lib/unified-transactions";
import { prisma } from "@/lib/prisma";

jest.mock("@/lib/prisma", () => {
  const findMany = jest.fn();
  const findUnique = jest.fn();
  return {
    prisma: {
      user: { findUnique },
      unifiedTransactions: { findMany },
    },
  };
});

const mockPrisma = prisma as unknown as {
  user: { findUnique: jest.Mock };
  unifiedTransactions: { findMany: jest.Mock };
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
});
