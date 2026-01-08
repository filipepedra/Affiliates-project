import {
  adjustCategoryTotalsForSplitMode,
  adjustMonthlyTotalsForSplitMode,
  filterSplitsForMonth,
  getDisplayAmount,
  getEffectiveAmountForAggregation,
  shouldShowTransaction,
  type SplitViewMode,
} from "@/lib/split-view-utils";
import type { UserSplitInfo } from "@/lib/api";

const baseSplit: UserSplitInfo = {
  id: "split-1",
  groupId: "group-1",
  groupName: "Grupo",
  groupIcon: "GP",
  unifiedTransactionId: "txn-1",
  transactionName: "Compra",
  transactionDateTime: "2025-01-15T12:00:00.000Z",
  transactionDate: "2025-01-15T00:00:00.000Z",
  category: "Mercado",
  creditDebitType: "DEBITO",
  totalAmountCents: 5000,
  userShareAmountCents: 2000,
  userShareBps: 4000,
  paidByCurrentUser: true,
  paidByUserId: "user-1",
  participants: [
    {
      userId: "user-1",
      userName: "User",
      userEmail: "user@example.com",
      shareBps: 4000,
      shareAmountCents: 2000,
    },
    {
      userId: "user-2",
      userName: "Other",
      userEmail: "other@example.com",
      shareBps: 6000,
      shareAmountCents: 3000,
    },
  ],
};

describe("split-view-utils", () => {
  describe("shouldShowTransaction", () => {
    const cases: Array<[SplitViewMode, boolean, boolean]> = [
      ["mine", false, true],
      ["mine", true, false],
      ["shared", false, false],
      ["shared", true, true],
      ["mine-and-shared", false, true],
      ["mine-and-shared", true, true],
    ];

    it.each(cases)(
      "mode %s returns %s when hasSplit=%s",
      (mode, hasSplit, expected) => {
        expect(shouldShowTransaction(hasSplit, mode)).toBe(expected);
      }
    );
  });

  describe("getDisplayAmount", () => {
    it("returns full amount when there is no split", () => {
      const result = getDisplayAmount(1200, undefined, "mine");
      expect(result).toEqual({ primary: 1200, hasSplit: false });
    });

    it("returns total amount for shared mode", () => {
      const result = getDisplayAmount(1200, baseSplit, "shared");
      expect(result).toEqual({ primary: 5000, hasSplit: true });
    });

    it("returns user share and total for mine-and-shared", () => {
      const result = getDisplayAmount(1200, baseSplit, "mine-and-shared");
      expect(result).toEqual({
        primary: 2000,
        secondary: 5000,
        hasSplit: true,
      });
    });
  });

  describe("getEffectiveAmountForAggregation", () => {
    it("returns 0 for split transactions in mine mode", () => {
      expect(getEffectiveAmountForAggregation(1200, baseSplit, "mine")).toBe(0);
    });

    it("returns full amount for split transactions in shared mode", () => {
      expect(getEffectiveAmountForAggregation(1200, baseSplit, "shared")).toBe(
        5000
      );
    });

    it("returns user share for split transactions in mine-and-shared mode", () => {
      expect(
        getEffectiveAmountForAggregation(1200, baseSplit, "mine-and-shared")
      ).toBe(2000);
    });

    it("returns amount for non-split transactions in mine mode", () => {
      expect(getEffectiveAmountForAggregation(1200, undefined, "mine")).toBe(
        1200
      );
    });
  });

  describe("adjustMonthlyTotalsForSplitMode", () => {
    const monthlyTotals = [
      { date: "2025-01-01T00:00:00.000Z", total: 100, label: "Jan" },
      { date: "2025-02-01T00:00:00.000Z", total: 200, label: "Feb" },
    ];

    it("subtracts split totals in mine mode", () => {
      const result = adjustMonthlyTotalsForSplitMode(
        monthlyTotals,
        [baseSplit],
        "mine"
      );
      expect(result[0].total).toBe(50);
      expect(result[1].total).toBe(200);
    });

    it("returns only split totals in shared mode", () => {
      const result = adjustMonthlyTotalsForSplitMode(
        monthlyTotals,
        [baseSplit],
        "shared"
      );
      expect(result[0].total).toBe(50);
      expect(result[1].total).toBe(0);
    });

    it("subtracts totals and adds user share in mine-and-shared mode", () => {
      const result = adjustMonthlyTotalsForSplitMode(
        monthlyTotals,
        [baseSplit],
        "mine-and-shared"
      );
      expect(result[0].total).toBe(70);
      expect(result[1].total).toBe(200);
    });

    it("returns zeros for shared mode with no splits", () => {
      const result = adjustMonthlyTotalsForSplitMode(
        monthlyTotals,
        [],
        "shared"
      );
      expect(result[0].total).toBe(0);
      expect(result[1].total).toBe(0);
    });
  });

  describe("adjustCategoryTotalsForSplitMode", () => {
    const categories = [
      { name: "Mercado", value: 100, percentage: 50 },
      { name: "Viagem", value: 50, percentage: 25 },
      { name: "Zero", value: 10, percentage: 5 },
    ];

    const otherSplit: UserSplitInfo = {
      ...baseSplit,
      id: "split-2",
      unifiedTransactionId: "txn-2",
      category: "Outros",
      totalAmountCents: 1000,
      userShareAmountCents: 1000,
    };

    const zeroSplit: UserSplitInfo = {
      ...baseSplit,
      id: "split-3",
      unifiedTransactionId: "txn-3",
      category: "Zero",
      totalAmountCents: 1000,
      userShareAmountCents: 0,
    };

    it("adjusts categories for shared mode and adds split-only categories", () => {
      const result = adjustCategoryTotalsForSplitMode(
        categories,
        [baseSplit, otherSplit],
        "shared"
      );

      const mercado = result.find(item => item.name === "Mercado");
      const outros = result.find(item => item.name === "Outros");

      expect(mercado?.value).toBe(50);
      expect(outros?.value).toBe(10);
      expect(mercado?.percentage).toBe(83);
      expect(outros?.percentage).toBe(17);
    });

    it("filters out zero-value categories after adjustment", () => {
      const result = adjustCategoryTotalsForSplitMode(
        categories,
        [zeroSplit],
        "shared"
      );

      expect(result.find(item => item.name === "Zero")).toBeUndefined();
    });
  });

  describe("filterSplitsForMonth", () => {
    it("filters splits within a given period", () => {
      const splits = [
        baseSplit,
        {
          ...baseSplit,
          id: "split-4",
          unifiedTransactionId: "txn-4",
          transactionDate: "2025-02-10T00:00:00.000Z",
          transactionDateTime: "2025-02-10T12:00:00.000Z",
        },
      ];

      const result = filterSplitsForMonth(
        splits,
        new Date("2025-01-01T00:00:00.000Z"),
        new Date("2025-01-31T23:59:59.000Z")
      );

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe("split-1");
    });
  });
});
