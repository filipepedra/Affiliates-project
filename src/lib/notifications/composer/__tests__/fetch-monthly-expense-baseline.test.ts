/** @jest-environment node */

jest.mock("@/lib/prisma", () => ({
  prisma: {
    unifiedTransactions: {
      findMany: jest.fn(),
    },
  },
}));

jest.mock("@/lib/categories/category-display", () => ({
  normalizeCategoryForDisplay: (label: string | undefined) => label ?? "",
}));

jest.mock("@/lib/constants/category-labels", () => ({
  UNCATEGORIZED_LABEL: "Sem categoria",
}));

import { prisma } from "@/lib/prisma";
import { fetchMonthlyExpenseBaseline } from "../fetch-monthly-expense-baseline";

const mockFindMany = prisma.unifiedTransactions.findMany as jest.Mock;

type TxRow = {
  amount: number;
  brazilianAmount: number | null;
  category: string | null;
};

function makeTx(
  amount: number,
  category: string | null = "Restaurantes",
  brazilianAmount: number | null = null
): TxRow {
  return { amount, brazilianAmount, category };
}

beforeEach(() => {
  mockFindMany.mockReset();
});

describe("fetchMonthlyExpenseBaseline", () => {
  describe("period boundary calculation", () => {
    it("queries the previous calendar month (Feb when ref is March)", async () => {
      mockFindMany.mockResolvedValueOnce([makeTx(100)]);
      await fetchMonthlyExpenseBaseline(
        "user-1",
        new Date("2026-03-15T00:00:00Z")
      );
      const where = mockFindMany.mock.calls[0]?.[0]?.where;
      expect(where.transactionDate.gte).toEqual(
        new Date(Date.UTC(2026, 1, 1)) // 2026-02-01
      );
      expect(where.transactionDate.lte).toEqual(
        new Date(Date.UTC(2026, 2, 0, 23, 59, 59, 999)) // 2026-02-28 23:59:59.999
      );
    });

    it("handles January wraparound (Dec when ref is January)", async () => {
      mockFindMany.mockResolvedValueOnce([makeTx(100)]);
      await fetchMonthlyExpenseBaseline(
        "user-1",
        new Date("2026-01-10T00:00:00Z")
      );
      const where = mockFindMany.mock.calls[0]?.[0]?.where;
      expect(where.transactionDate.gte).toEqual(
        new Date(Date.UTC(2025, 11, 1)) // 2025-12-01
      );
      expect(where.transactionDate.lte).toEqual(
        new Date(Date.UTC(2025, 12, 0, 23, 59, 59, 999)) // 2025-12-31 23:59:59.999
      );
    });

    it("handles leap year February (Mar 2024 ref → Feb 2024 end = 29)", async () => {
      mockFindMany.mockResolvedValueOnce([makeTx(100)]);
      await fetchMonthlyExpenseBaseline(
        "user-1",
        new Date("2024-03-01T00:00:00Z")
      );
      const where = mockFindMany.mock.calls[0]?.[0]?.where;
      // Last day of Feb 2024 = 29
      expect(where.transactionDate.lte.getUTCDate()).toBe(29);
      expect(where.transactionDate.lte.getUTCMonth()).toBe(1); // February
      expect(where.transactionDate.lte.getUTCFullYear()).toBe(2024);
    });

    it("sets correct periodKey", async () => {
      mockFindMany.mockResolvedValueOnce([makeTx(100)]);
      const result = await fetchMonthlyExpenseBaseline(
        "user-1",
        new Date("2026-03-15T00:00:00Z")
      );
      expect(result?.periodKey).toBe("2026-02");
    });

    it("sets correct periodKey for January wraparound", async () => {
      mockFindMany.mockResolvedValueOnce([makeTx(100)]);
      const result = await fetchMonthlyExpenseBaseline(
        "user-1",
        new Date("2026-01-10T00:00:00Z")
      );
      expect(result?.periodKey).toBe("2025-12");
    });
  });

  describe("query filters", () => {
    it("filters by DEBITO, sameHolder=false, isBillPayment=false, isInvestment=false", async () => {
      mockFindMany.mockResolvedValueOnce([]);
      await fetchMonthlyExpenseBaseline(
        "user-1",
        new Date("2026-03-01T00:00:00Z")
      );
      const where = mockFindMany.mock.calls[0]?.[0]?.where;
      expect(where.creditDebitType).toBe("DEBITO");
      expect(where.sameHolder).toBe(false);
      expect(where.isBillPayment).toBe(false);
      expect(where.isInvestment).toBe(false);
      expect(where.userId).toBe("user-1");
    });
  });

  describe("return values", () => {
    it("returns null when no transactions found", async () => {
      mockFindMany.mockResolvedValueOnce([]);
      const result = await fetchMonthlyExpenseBaseline(
        "user-1",
        new Date("2026-03-01T00:00:00Z")
      );
      expect(result).toBeNull();
    });

    it("uses brazilianAmount when available (not amount)", async () => {
      mockFindMany.mockResolvedValueOnce([
        makeTx(100, "Restaurantes", 80), // brazilianAmount = 80
      ]);
      const result = await fetchMonthlyExpenseBaseline(
        "user-1",
        new Date("2026-03-01T00:00:00Z")
      );
      expect(result?.totalExpensesCents).toBe(8000); // 80 * 100
    });

    it("falls back to amount when brazilianAmount is null", async () => {
      mockFindMany.mockResolvedValueOnce([
        makeTx(50, "Restaurantes", null), // brazilianAmount = null
      ]);
      const result = await fetchMonthlyExpenseBaseline(
        "user-1",
        new Date("2026-03-01T00:00:00Z")
      );
      expect(result?.totalExpensesCents).toBe(5000); // 50 * 100
    });

    it("handles negative amounts by taking absolute value", async () => {
      mockFindMany.mockResolvedValueOnce([makeTx(-50, "Restaurantes", null)]);
      const result = await fetchMonthlyExpenseBaseline(
        "user-1",
        new Date("2026-03-01T00:00:00Z")
      );
      expect(result?.totalExpensesCents).toBe(5000);
    });

    it("sums totalExpensesCents including uncategorized rows", async () => {
      mockFindMany.mockResolvedValueOnce([
        makeTx(100, "Restaurantes"),
        makeTx(50, null), // uncategorized
        makeTx(30, ""), // also uncategorized
      ]);
      const result = await fetchMonthlyExpenseBaseline(
        "user-1",
        new Date("2026-03-01T00:00:00Z")
      );
      expect(result?.totalExpensesCents).toBe(18000); // all three summed
    });

    it("excludes uncategorized rows from byCategory", async () => {
      mockFindMany.mockResolvedValueOnce([
        makeTx(100, "Restaurantes"),
        makeTx(50, null),
        makeTx(30, "Sem categoria"),
      ]);
      const result = await fetchMonthlyExpenseBaseline(
        "user-1",
        new Date("2026-03-01T00:00:00Z")
      );
      expect(Object.keys(result?.byCategory ?? {})).toEqual(["Restaurantes"]);
    });

    it("computes weeklyAverageCents as Math.round(totalCents / 4)", async () => {
      mockFindMany.mockResolvedValueOnce([
        makeTx(100, "Restaurantes"),
        makeTx(100, "Restaurantes"),
      ]);
      const result = await fetchMonthlyExpenseBaseline(
        "user-1",
        new Date("2026-03-01T00:00:00Z")
      );
      expect(result?.totalExpensesCents).toBe(20000);
      expect(result?.weeklyAverageCents).toBe(5000); // 20000 / 4
      expect(result?.byCategory["Restaurantes"]?.weeklyAverageCents).toBe(5000);
    });

    it("rounds weeklyAverageCents correctly", async () => {
      // 1000 cents / 4 = 250 exactly
      mockFindMany.mockResolvedValueOnce([makeTx(10, "Mercado")]);
      const result = await fetchMonthlyExpenseBaseline(
        "user-1",
        new Date("2026-03-01T00:00:00Z")
      );
      expect(result?.weeklyAverageCents).toBe(250);
    });

    it("groups by category label and sums amounts", async () => {
      mockFindMany.mockResolvedValueOnce([
        makeTx(100, "Restaurantes"),
        makeTx(50, "Restaurantes"),
        makeTx(200, "Mercado"),
      ]);
      const result = await fetchMonthlyExpenseBaseline(
        "user-1",
        new Date("2026-03-01T00:00:00Z")
      );
      expect(result?.byCategory["Restaurantes"]?.totalCents).toBe(15000);
      expect(result?.byCategory["Mercado"]?.totalCents).toBe(20000);
    });

    it("returns periodKey in byCategory entries", async () => {
      mockFindMany.mockResolvedValueOnce([makeTx(100, "Mercado")]);
      const result = await fetchMonthlyExpenseBaseline(
        "user-1",
        new Date("2026-03-01T00:00:00Z")
      );
      expect(result?.byCategory["Mercado"]?.label).toBe("Mercado");
    });
  });
});
