import {
  adjustCategoryTotalsForSplitMode,
  adjustCategoryMonthlyTotalsForSplitMode,
  adjustMonthlyTotalsForSplitMode,
  filterSplitsForMonth,
  getDisplayAmount,
  getEffectiveAmountForAggregation,
  shouldShowTransaction,
  type SplitViewMode,
} from "@/lib/split-view-utils";
import type { UserSplitInfo } from "@/lib/api";
import { UNCATEGORIZED_LABEL } from "@/lib/constants/category-labels";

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
      shareBps: 4000,
      shareAmountCents: 2000,
    },
    {
      userId: "user-2",
      userName: "Other",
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

    it("subtracts split totals paid by the current user in mine mode", () => {
      const result = adjustMonthlyTotalsForSplitMode(
        monthlyTotals,
        [baseSplit],
        "mine",
        "expenses"
      );
      expect(result[0].total).toBe(50);
      expect(result[1].total).toBe(200);
    });

    it("returns only split totals in shared mode", () => {
      const result = adjustMonthlyTotalsForSplitMode(
        monthlyTotals,
        [baseSplit],
        "shared",
        "expenses"
      );
      expect(result[0].total).toBe(50);
      expect(result[1].total).toBe(0);
    });

    it("subtracts totals and adds user share in mine-and-shared mode", () => {
      const result = adjustMonthlyTotalsForSplitMode(
        monthlyTotals,
        [baseSplit],
        "mine-and-shared",
        "expenses"
      );
      expect(result[0].total).toBe(70);
      expect(result[1].total).toBe(200);
    });

    it("returns zeros for shared mode with no splits", () => {
      const result = adjustMonthlyTotalsForSplitMode(
        monthlyTotals,
        [],
        "shared",
        "expenses"
      );
      expect(result[0].total).toBe(0);
      expect(result[1].total).toBe(0);
    });

    it("does not subtract splits paid by others in mine mode", () => {
      const otherPaidSplit: UserSplitInfo = {
        ...baseSplit,
        id: "split-other-paid",
        unifiedTransactionId: "txn-other-paid",
        paidByCurrentUser: false,
      };

      const result = adjustMonthlyTotalsForSplitMode(
        monthlyTotals,
        [otherPaidSplit],
        "mine",
        "expenses"
      );
      expect(result[0].total).toBe(100);
    });

    it("adds user share for splits paid by others in mine-and-shared mode", () => {
      const otherPaidSplit: UserSplitInfo = {
        ...baseSplit,
        id: "split-other-paid-2",
        unifiedTransactionId: "txn-other-paid-2",
        paidByCurrentUser: false,
      };

      const result = adjustMonthlyTotalsForSplitMode(
        monthlyTotals,
        [otherPaidSplit],
        "mine-and-shared",
        "expenses"
      );
      expect(result[0].total).toBe(120);
    });

    it("ignores CREDITO splits when adjusting expense monthly totals", () => {
      const creditSplit: UserSplitInfo = {
        ...baseSplit,
        id: "split-credit-monthly",
        unifiedTransactionId: "txn-credit-monthly",
        creditDebitType: "CREDITO",
      };

      const result = adjustMonthlyTotalsForSplitMode(
        monthlyTotals,
        [creditSplit],
        "shared",
        "expenses"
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
      category: UNCATEGORIZED_LABEL,
      totalAmountCents: 1000,
      userShareAmountCents: 1000,
    };

    const ownedSplit: UserSplitInfo = {
      ...baseSplit,
      id: "split-3",
      unifiedTransactionId: "txn-3",
      category: "Zero",
      totalAmountCents: 1000,
      userShareAmountCents: 1000,
    };

    it("adjusts categories for shared mode and adds split-only categories", () => {
      const result = adjustCategoryTotalsForSplitMode(
        categories,
        [baseSplit, otherSplit],
        "shared",
        "expenses"
      );

      const mercado = result.find(item => item.name === "Mercado");
      const outros = result.find(item => item.name === UNCATEGORIZED_LABEL);

      expect(mercado?.value).toBe(50);
      expect(outros?.value).toBe(10);
      // (50 / (50 + 10)) * 100 = 83.33 → rounds to 83
      expect(mercado?.percentage).toBe(83);
      // (10 / (50 + 10)) * 100 = 16.66 → rounds to 17
      expect(outros?.percentage).toBe(17);
    });

    it("filters out zero-value categories after adjustment", () => {
      const result = adjustCategoryTotalsForSplitMode(
        categories,
        [ownedSplit],
        "mine",
        "expenses"
      );

      expect(result.find(item => item.name === "Zero")).toBeUndefined();
    });

    it("adds split-only categories in mine-and-shared mode using user share", () => {
      const splitOnly: UserSplitInfo = {
        ...baseSplit,
        id: "split-only",
        unifiedTransactionId: "txn-split-only",
        category: "Eventos",
        totalAmountCents: 3000,
        userShareAmountCents: 1500,
        paidByCurrentUser: false,
      };

      const result = adjustCategoryTotalsForSplitMode(
        categories,
        [splitOnly],
        "mine-and-shared",
        "expenses"
      );

      const eventos = result.find(item => item.name === "Eventos");
      expect(eventos?.value).toBe(15);
    });

    it("aggregates multiple splits for the same transaction", () => {
      const duplicatedSplitA: UserSplitInfo = {
        ...baseSplit,
        id: "split-dup-a",
        unifiedTransactionId: "txn-dup",
        category: "Mercado",
        totalAmountCents: 1200,
        userShareAmountCents: 600,
      };

      const duplicatedSplitB: UserSplitInfo = {
        ...baseSplit,
        id: "split-dup-b",
        unifiedTransactionId: "txn-dup",
        category: "Mercado",
        totalAmountCents: 800,
        userShareAmountCents: 400,
      };

      const result = adjustCategoryTotalsForSplitMode(
        categories,
        [duplicatedSplitA, duplicatedSplitB],
        "shared",
        "expenses"
      );

      const mercado = result.find(item => item.name === "Mercado");
      expect(mercado?.value).toBe(20);
    });

    it("filters out zero-total split categories in shared mode", () => {
      const zeroSplit: UserSplitInfo = {
        ...baseSplit,
        id: "split-zero",
        unifiedTransactionId: "txn-zero",
        category: "Zero",
        totalAmountCents: 0,
        userShareAmountCents: 0,
      };

      const result = adjustCategoryTotalsForSplitMode(
        categories,
        [zeroSplit],
        "shared",
        "expenses"
      );

      expect(result.find(item => item.name === "Zero")).toBeUndefined();
    });

    it("handles userShareAmountCents larger than totalAmountCents", () => {
      const invalidShareSplit: UserSplitInfo = {
        ...baseSplit,
        id: "split-invalid-share",
        unifiedTransactionId: "txn-invalid-share",
        category: "Mercado",
        totalAmountCents: 1000,
        userShareAmountCents: 2500,
        paidByCurrentUser: false,
      };

      const result = adjustCategoryTotalsForSplitMode(
        categories,
        [invalidShareSplit],
        "mine-and-shared",
        "expenses"
      );

      const mercado = result.find(item => item.name === "Mercado");
      expect(mercado?.value).toBe(125);
    });

    it("ignores CREDITO splits when adjusting expense category totals", () => {
      const creditSplit: UserSplitInfo = {
        ...baseSplit,
        id: "split-credit-category",
        unifiedTransactionId: "txn-credit-category",
        creditDebitType: "CREDITO",
      };

      const result = adjustCategoryTotalsForSplitMode(
        categories,
        [creditSplit],
        "shared",
        "expenses"
      );

      expect(result).toEqual([]);
    });
  });

  describe("adjustCategoryMonthlyTotalsForSplitMode", () => {
    const monthlyTotals = [
      { date: "2025-01-01T00:00:00.000Z", total: 80, label: "Jan" },
      { date: "2025-02-01T00:00:00.000Z", total: 120, label: "Feb" },
    ];

    it("returns zeros for shared mode when no split exists in a month", () => {
      const result = adjustCategoryMonthlyTotalsForSplitMode(
        monthlyTotals,
        [baseSplit],
        "shared",
        "expenses",
        "Mercado"
      );

      expect(result[0].total).toBe(50);
      expect(result[1].total).toBe(0);
    });

    it("adds user share for splits paid by others in mine-and-shared mode", () => {
      const otherPaidSplit: UserSplitInfo = {
        ...baseSplit,
        id: "split-monthly-other",
        unifiedTransactionId: "txn-monthly-other",
        paidByCurrentUser: false,
      };

      const result = adjustCategoryMonthlyTotalsForSplitMode(
        monthlyTotals,
        [otherPaidSplit],
        "mine-and-shared",
        "expenses",
        "Mercado"
      );

      expect(result[0].total).toBe(100);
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

    it("includes splits on period boundaries", () => {
      const startSplit: UserSplitInfo = {
        ...baseSplit,
        id: "split-start",
        unifiedTransactionId: "txn-start",
        transactionDate: "2025-01-01T00:00:00.000Z",
        transactionDateTime: "2025-01-01T00:00:00.000Z",
      };

      const endSplit: UserSplitInfo = {
        ...baseSplit,
        id: "split-end",
        unifiedTransactionId: "txn-end",
        transactionDate: "2025-01-31T23:59:59.000Z",
        transactionDateTime: "2025-01-31T23:59:59.000Z",
      };

      const result = filterSplitsForMonth(
        [startSplit, endSplit],
        new Date("2025-01-01T00:00:00.000Z"),
        new Date("2025-01-31T23:59:59.000Z")
      );

      expect(result).toHaveLength(2);
    });

    it("excludes splits with missing dates", () => {
      const missingDateSplit: UserSplitInfo = {
        ...baseSplit,
        id: "split-missing-date",
        unifiedTransactionId: "txn-missing-date",
        transactionDate: "",
        transactionDateTime: "",
      };

      const result = filterSplitsForMonth(
        [missingDateSplit],
        new Date("2025-01-01T00:00:00.000Z"),
        new Date("2025-01-31T23:59:59.000Z")
      );

      expect(result).toHaveLength(0);
    });
  });
});
