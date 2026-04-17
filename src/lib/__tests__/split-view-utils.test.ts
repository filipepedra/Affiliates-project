import {
  adjustCategoryMonthlyTotalsForSplits,
  adjustCategoryTotalsForSplits,
  adjustMonthlyTotalsForSplits,
  filterSplitsForMonth,
  getDisplayAmount,
  getEffectiveAmountForAggregation,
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
  describe("getDisplayAmount", () => {
    it("returns full amount when there is no split", () => {
      const result = getDisplayAmount(1200, undefined);
      expect(result).toEqual({ primary: 1200, hasSplit: false });
    });

    it("getDisplayAmount returns user share as primary and total as secondary for split transactions", () => {
      const result = getDisplayAmount(1200, baseSplit);
      expect(result).toEqual({
        primary: 2000,
        secondary: 5000,
        hasSplit: true,
      });
    });
  });

  describe("getEffectiveAmountForAggregation", () => {
    it("returns user share for split transactions", () => {
      expect(getEffectiveAmountForAggregation(1200, baseSplit)).toBe(2000);
    });

    it("returns amount for non-split transactions", () => {
      expect(getEffectiveAmountForAggregation(1200, undefined)).toBe(1200);
    });
  });

  describe("adjustMonthlyTotalsForSplits", () => {
    const monthlyTotals = [
      { date: "2025-01-01T00:00:00.000Z", total: 100, label: "Jan" },
      { date: "2025-02-01T00:00:00.000Z", total: 200, label: "Feb" },
    ];

    it("subtracts paid amount and adds user share", () => {
      const result = adjustMonthlyTotalsForSplits(
        monthlyTotals,
        [baseSplit],
        "expenses"
      );
      expect(result[0].total).toBe(70);
      expect(result[1].total).toBe(200);
    });

    it("returns original totals when there are no splits", () => {
      const result = adjustMonthlyTotalsForSplits(
        monthlyTotals,
        [],
        "expenses"
      );
      expect(result).toEqual(monthlyTotals);
    });

    it("adds user share for splits paid by others", () => {
      const otherPaidSplit: UserSplitInfo = {
        ...baseSplit,
        id: "split-other-paid",
        unifiedTransactionId: "txn-other-paid",
        paidByCurrentUser: false,
      };

      const result = adjustMonthlyTotalsForSplits(
        monthlyTotals,
        [otherPaidSplit],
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

      const result = adjustMonthlyTotalsForSplits(
        monthlyTotals,
        [creditSplit],
        "expenses"
      );

      expect(result).toEqual(monthlyTotals);
    });

    it("adjusts income monthly totals using only CREDITO splits", () => {
      const creditSplit: UserSplitInfo = {
        ...baseSplit,
        id: "split-income-monthly",
        unifiedTransactionId: "txn-income-monthly",
        creditDebitType: "CREDITO",
        totalAmountCents: 5000,
        userShareAmountCents: 2000,
        paidByCurrentUser: true,
      };

      const result = adjustMonthlyTotalsForSplits(
        monthlyTotals,
        [creditSplit],
        "income"
      );

      expect(result[0].total).toBe(70);
      expect(result[1].total).toBe(200);
    });
  });

  describe("adjustCategoryTotalsForSplits", () => {
    const categories = [
      { name: "Mercado", value: 100, percentage: 50 },
      { name: "Viagens", value: 50, percentage: 25 },
      { name: "Zero", value: 10, percentage: 5 },
    ];

    it("adjusts categories and adds split-only categories using user share", () => {
      const splitOnly: UserSplitInfo = {
        ...baseSplit,
        id: "split-only",
        unifiedTransactionId: "txn-split-only",
        category: UNCATEGORIZED_LABEL,
        totalAmountCents: 3000,
        userShareAmountCents: 1000,
        paidByCurrentUser: false,
      };

      const result = adjustCategoryTotalsForSplits(
        categories,
        [baseSplit, splitOnly],
        "expenses"
      );

      const mercado = result.find(item => item.name === "Mercado");
      const splitCategory = result.find(
        item => item.name === UNCATEGORIZED_LABEL
      );

      expect(mercado?.value).toBe(70);
      expect(splitCategory?.value).toBe(10);
    });

    it("filters out zero-value categories after adjustment", () => {
      const zeroingSplit: UserSplitInfo = {
        ...baseSplit,
        id: "split-zeroing",
        unifiedTransactionId: "txn-zeroing",
        category: "Zero",
        totalAmountCents: 1000,
        userShareAmountCents: 0,
        paidByCurrentUser: true,
      };

      const result = adjustCategoryTotalsForSplits(
        categories,
        [zeroingSplit],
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

      const result = adjustCategoryTotalsForSplits(
        categories,
        [invalidShareSplit],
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

      const result = adjustCategoryTotalsForSplits(
        categories,
        [creditSplit],
        "expenses"
      );

      expect(result).toEqual(categories);
    });

    it("adjusts income category totals and adds split-only income categories", () => {
      const salarySplit: UserSplitInfo = {
        ...baseSplit,
        id: "split-income-category",
        unifiedTransactionId: "txn-income-category",
        category: "Salario",
        creditDebitType: "CREDITO",
        totalAmountCents: 5000,
        userShareAmountCents: 2000,
        paidByCurrentUser: true,
      };
      const bonusSplit: UserSplitInfo = {
        ...baseSplit,
        id: "split-income-bonus",
        unifiedTransactionId: "txn-income-bonus",
        category: "Bonus",
        creditDebitType: "CREDITO",
        totalAmountCents: 3000,
        userShareAmountCents: 1000,
        paidByCurrentUser: false,
      };

      const result = adjustCategoryTotalsForSplits(
        [{ name: "Salario", value: 100, percentage: 100 }],
        [salarySplit, bonusSplit],
        "income"
      );

      expect(result).toEqual([
        expect.objectContaining({ name: "Salario", value: 70 }),
        expect.objectContaining({ name: "Bonus", value: 10 }),
      ]);
    });
  });

  describe("adjustCategoryMonthlyTotalsForSplits", () => {
    const monthlyTotals = [
      { date: "2025-01-01T00:00:00.000Z", total: 80, label: "Jan" },
      { date: "2025-02-01T00:00:00.000Z", total: 120, label: "Feb" },
    ];

    it("returns adjusted totals for the selected category", () => {
      const result = adjustCategoryMonthlyTotalsForSplits(
        monthlyTotals,
        [baseSplit],
        "expenses",
        "Mercado"
      );

      expect(result[0].total).toBe(50);
      expect(result[1].total).toBe(120);
    });

    it("adds user share for splits paid by others", () => {
      const otherPaidSplit: UserSplitInfo = {
        ...baseSplit,
        id: "split-monthly-other",
        unifiedTransactionId: "txn-monthly-other",
        paidByCurrentUser: false,
      };

      const result = adjustCategoryMonthlyTotalsForSplits(
        monthlyTotals,
        [otherPaidSplit],
        "expenses",
        "Mercado"
      );

      expect(result[0].total).toBe(100);
    });

    it("adjusts income category monthly totals", () => {
      const incomeSplit: UserSplitInfo = {
        ...baseSplit,
        id: "split-income-monthly-category",
        unifiedTransactionId: "txn-income-monthly-category",
        category: "Mercado",
        creditDebitType: "CREDITO",
        totalAmountCents: 5000,
        userShareAmountCents: 2000,
        paidByCurrentUser: true,
      };

      const result = adjustCategoryMonthlyTotalsForSplits(
        monthlyTotals,
        [incomeSplit],
        "income",
        "Mercado"
      );

      expect(result[0].total).toBe(50);
      expect(result[1].total).toBe(120);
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
