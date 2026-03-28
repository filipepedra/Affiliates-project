/** @jest-environment node */

import { fetchUnifiedTransactions } from "@/lib/unified-transactions";
import { prisma } from "@/lib/prisma";
import { getCustomMonthPeriods } from "@/lib/transactions/date-utils";

jest.mock("@/lib/prisma", () => {
  const findUnique = jest.fn();
  const findMany = jest.fn();
  return {
    prisma: {
      user: { findUnique },
      unifiedTransactions: { findMany },
    },
  };
});

jest.mock("@/lib/transactions/date-utils", () => ({
  getCustomMonthPeriods: jest.fn(),
}));

const mockPrisma = prisma as unknown as {
  user: { findUnique: jest.Mock };
  unifiedTransactions: { findMany: jest.Mock };
};

const mockGetCustomMonthPeriods = getCustomMonthPeriods as jest.Mock;

describe("fetchUnifiedTransactions summary grouping", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.user.findUnique.mockResolvedValue({ monthStartDay: 1 });
    mockGetCustomMonthPeriods.mockReturnValue([
      {
        key: "2025-01",
        label: "Jan/2025",
        start: new Date("2025-01-01T00:00:00.000Z"),
        end: new Date("2025-01-31T23:59:59.000Z"),
      },
      {
        key: "2025-02",
        label: "Fev/2025",
        start: new Date("2025-02-01T00:00:00.000Z"),
        end: new Date("2025-02-28T23:59:59.000Z"),
      },
    ]);
  });

  it("groups by transactionDate within period bounds and respects upper limit", async () => {
    mockPrisma.unifiedTransactions.findMany.mockResolvedValue([
      {
        amount: 100,
        brazilianAmount: null,
        transactionDate: new Date("2025-02-05T10:00:00.000Z"),
        category: "Restaurantes e bares",
      },
      {
        amount: 50,
        brazilianAmount: null,
        transactionDate: new Date("2025-01-15T10:00:00.000Z"),
        category: "Transporte",
      },
    ]);

    const result = await fetchUnifiedTransactions({
      userId: "user-1",
      creditDebitType: "DEBITO",
    });

    const where =
      mockPrisma.unifiedTransactions.findMany.mock.calls[0][0].where;

    expect(where.transactionDate.gte.toISOString()).toBe(
      "2025-01-01T00:00:00.000Z"
    );
    expect(where.transactionDate.lte.toISOString()).toBe(
      "2025-02-28T23:59:59.000Z"
    );

    expect(result.view).toBe("summary");
    if (result.view !== "summary") {
      throw new Error("Expected summary view");
    }
    expect(result.data.totalTransactions).toBe(2);

    const feb = result.data.monthlyTotals.find(m => m.label === "Fev/2025");
    const jan = result.data.monthlyTotals.find(m => m.label === "Jan/2025");
    expect(feb?.total).toBe(100);
    expect(jan?.total).toBe(50);

    const febCategories = result.data.categoriesByMonth.find(
      m => m.label === "Fev/2025"
    )?.categories;
    expect(febCategories).toEqual([
      { name: "Restaurantes e bares", value: 100 },
    ]);
  });
});
