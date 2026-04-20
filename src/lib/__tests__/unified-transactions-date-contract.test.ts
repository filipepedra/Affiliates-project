/** @jest-environment node */

import { fetchUnifiedTransactions } from "@/lib/unified-transactions";
import { prisma } from "@/lib/prisma";
import { getCustomMonthPeriods } from "@/lib/transactions/date-utils";

jest.mock("@/lib/prisma", () => {
  const findMany = jest.fn();
  const findUnique = jest.fn();
  const count = jest.fn();
  return {
    prisma: {
      user: { findUnique },
      unifiedTransactions: { findMany, count },
    },
  };
});

jest.mock("@/lib/transactions/date-utils", () => ({
  getCustomMonthPeriods: jest.fn(),
}));

const mockPrisma = prisma as unknown as {
  user: { findUnique: jest.Mock };
  unifiedTransactions: { findMany: jest.Mock; count: jest.Mock };
};

const mockGetCustomMonthPeriods = getCustomMonthPeriods as jest.Mock;

describe("fetchUnifiedTransactions date contract", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.user.findUnique.mockResolvedValue({ monthStartDay: 1 });
    mockPrisma.unifiedTransactions.count.mockResolvedValue(0);
  });

  it("uses transactionDate (bill date) as dateTime for installments", async () => {
    const billDate = new Date("2025-03-10T12:00:00.000Z");
    const purchaseDate = new Date("2025-01-15T15:30:00.000Z");

    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([
      {
        id: "tx-installment",
        transactionName: "Compra parcelada",
        transactionType: "COMPRA",
        sourceType: "credit-card",
        paymentType: "A_PRAZO",
        amount: 100,
        currency: "BRL",
        brazilianAmount: null,
        creditDebitType: "DEBITO",
        transactionDate: billDate,
        transactionDateTime: purchaseDate,
        accountId: "acc-1",
      },
    ]);

    const result = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      limit: 10,
    });

    expect(result.view).toBe("transactions");
    if (result.view !== "transactions") {
      throw new Error("Expected transactions view");
    }
    expect(result.data.transactions[0].dateTime).toEqual(billDate);
  });

  it("keeps purchase date for non-installments (conta or à vista)", async () => {
    const purchaseDate = new Date("2025-02-05T10:00:00.000Z");

    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([
      {
        id: "tx-avista",
        transactionName: "Compra à vista",
        transactionType: "COMPRA",
        sourceType: "credit-card",
        paymentType: "A_VISTA",
        amount: 80,
        currency: "BRL",
        brazilianAmount: null,
        creditDebitType: "DEBITO",
        transactionDate: purchaseDate,
        transactionDateTime: purchaseDate,
        accountId: "acc-1",
      },
    ]);

    const result = await fetchUnifiedTransactions({
      userId: "user-1",
      view: "transactions",
      limit: 10,
    });

    if (result.view !== "transactions") {
      throw new Error("Expected transactions view");
    }
    expect(result.data.transactions[0].dateTime).toEqual(purchaseDate);
  });

  it("buckets future bill dates in the correct month on summary view", async () => {
    const billDate = new Date("2025-03-12T09:00:00.000Z");
    mockGetCustomMonthPeriods.mockReturnValue([
      {
        key: "2025-01",
        label: "Jan/2025",
        start: new Date("2025-01-01T00:00:00.000Z"),
        end: new Date("2025-01-31T23:59:59.999Z"),
      },
      {
        key: "2025-02",
        label: "Fev/2025",
        start: new Date("2025-02-01T00:00:00.000Z"),
        end: new Date("2025-02-28T23:59:59.999Z"),
      },
      {
        key: "2025-03",
        label: "Mar/2025",
        start: new Date("2025-03-01T00:00:00.000Z"),
        end: new Date("2025-03-31T23:59:59.999Z"),
      },
    ]);

    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([
      {
        amount: 150,
        brazilianAmount: null,
        transactionDate: billDate,
        category: "Compras",
      },
    ]);

    const result = await fetchUnifiedTransactions({
      userId: "user-1",
      creditDebitType: "DEBITO",
    });

    if (result.view !== "summary") {
      throw new Error("Expected summary view");
    }
    const march = result.data.monthlyTotals.find(m => m.label === "Mar/2025");
    expect(march?.total).toBe(150);
    expect(result.data.totalTransactions).toBe(1);
  });
});
