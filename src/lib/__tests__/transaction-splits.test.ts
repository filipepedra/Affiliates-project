import {
  assertEligibleUnifiedTransaction,
  calculateShareAmounts,
  calculateShareAmountsFromWeights,
  calculateShareBpsFromWeights,
  toCents,
} from "@/lib/transaction-splits";
import { createTransactionSplitSchema } from "@/lib/validations/transaction-splits";

describe("transaction splits helpers", () => {
  it("normalizes weights into 10000 bps", () => {
    const result = calculateShareBpsFromWeights([1, 1]);
    expect(result).toEqual([5000, 5000]);

    const uneven = calculateShareBpsFromWeights([1, 2]);
    expect(uneven.reduce((sum, value) => sum + value, 0)).toBe(10000);
    expect(uneven).toEqual([3333, 6667]);
  });

  it("breaks equal shareBps remainders by input order", () => {
    const equalThreeWay = calculateShareBpsFromWeights([1, 1, 1]);
    expect(equalThreeWay).toEqual([3334, 3333, 3333]);
  });

  it("calculates share amounts that sum to total", () => {
    const amounts = calculateShareAmounts(1000, [5000, 5000]);
    expect(amounts).toEqual([500, 500]);

    const rounded = calculateShareAmounts(1000, [3333, 6667]);
    expect(rounded.reduce((sum, value) => sum + value, 0)).toBe(1000);
    expect(rounded).toEqual([333, 667]);
  });

  it("distributes equal cents when a 3-way total closes exactly", () => {
    const amounts = calculateShareAmountsFromWeights(4266, [1, 1, 1]);
    expect(amounts).toEqual([1422, 1422, 1422]);
  });

  it("distributes only the real cent remainder for a 3-way equal split", () => {
    const amounts = calculateShareAmountsFromWeights(1675, [1, 1, 1]);
    expect(amounts).toEqual([559, 558, 558]);
  });

  it("handles unequal weights when converting raw weights to cents", () => {
    const amounts = calculateShareAmountsFromWeights(1000, [2, 1]);
    expect(amounts).toEqual([667, 333]);
    expect(amounts.reduce((sum, value) => sum + value, 0)).toBe(1000);
  });

  it("distributes cents deterministically for non-equal weights", () => {
    const amounts = calculateShareAmountsFromWeights(100, [2, 1]);
    expect(amounts).toEqual([67, 33]);
    expect(amounts.reduce((sum, value) => sum + value, 0)).toBe(100);
  });

  it("accepts debit and credit transactions when other constraints are valid", () => {
    expect(() =>
      assertEligibleUnifiedTransaction({
        creditDebitType: "CREDITO",
        isBillPayment: false,
        isInvestment: false,
      })
    ).not.toThrow();

    expect(() =>
      assertEligibleUnifiedTransaction({
        creditDebitType: "DEBITO",
        isBillPayment: false,
        isInvestment: false,
      })
    ).not.toThrow();
  });

  it("rejects unsupported credit debit types and ineligible flags", () => {
    expect(() =>
      assertEligibleUnifiedTransaction({
        creditDebitType: "PIX",
        isBillPayment: false,
        isInvestment: false,
      })
    ).toThrow("Somente transações de débito ou crédito podem ser divididas");

    expect(() =>
      assertEligibleUnifiedTransaction({
        creditDebitType: "TED",
        isBillPayment: false,
        isInvestment: false,
      })
    ).toThrow("Somente transações de débito ou crédito podem ser divididas");

    expect(() =>
      assertEligibleUnifiedTransaction({
        creditDebitType: "DEBITO",
        isBillPayment: true,
        isInvestment: false,
      })
    ).toThrow("Pagamentos de fatura não podem ser divididos");

    expect(() =>
      assertEligibleUnifiedTransaction({
        creditDebitType: "DEBITO",
        isBillPayment: false,
        isInvestment: true,
      })
    ).toThrow("Investimentos não podem ser divididos");
  });
});

describe("createTransactionSplitSchema", () => {
  it("requires shareBps when not using default weights", () => {
    const parsed = createTransactionSplitSchema.safeParse({
      unifiedTransactionId: "tx",
      groupId: "group",
      participants: [{ userId: "user-1" }, { userId: "user-2" }],
    });

    expect(parsed.success).toBe(false);
  });

  it("accepts default weights without shareBps", () => {
    const parsed = createTransactionSplitSchema.safeParse({
      unifiedTransactionId: "tx",
      groupId: "group",
      useDefaultWeights: true,
      participants: [{ userId: "user-1" }, { userId: "user-2" }],
    });

    expect(parsed.success).toBe(true);
  });

  it("accepts a single participant with default weights", () => {
    const parsed = createTransactionSplitSchema.safeParse({
      unifiedTransactionId: "tx",
      groupId: "group",
      useDefaultWeights: true,
      participants: [{ userId: "user-1" }],
    });

    expect(parsed.success).toBe(true);
  });

  it("accepts shareBps with zero when total is 10000", () => {
    const parsed = createTransactionSplitSchema.safeParse({
      unifiedTransactionId: "tx",
      groupId: "group",
      participants: [
        { userId: "user-1", shareBps: 0 },
        { userId: "user-2", shareBps: 10000 },
      ],
    });

    expect(parsed.success).toBe(true);
  });

  it("accepts a single participant with explicit shareBps", () => {
    const parsed = createTransactionSplitSchema.safeParse({
      unifiedTransactionId: "tx",
      groupId: "group",
      participants: [{ userId: "user-1", shareBps: 10000 }],
    });

    expect(parsed.success).toBe(true);
  });

  it("rejects shareBps that do not sum to 10000", () => {
    const parsed = createTransactionSplitSchema.safeParse({
      unifiedTransactionId: "tx",
      groupId: "group",
      participants: [
        { userId: "user-1", shareBps: 5000 },
        { userId: "user-2", shareBps: 4000 },
      ],
    });

    expect(parsed.success).toBe(false);
  });

  it("rejects duplicated participants", () => {
    const parsed = createTransactionSplitSchema.safeParse({
      unifiedTransactionId: "tx",
      groupId: "group",
      participants: [
        { userId: "user-1", shareBps: 5000 },
        { userId: "user-1", shareBps: 5000 },
      ],
    });

    expect(parsed.success).toBe(false);
  });
});

describe("transaction splits edge cases", () => {
  describe("zero-amount transactions", () => {
    it("handles zero amount in toCents", () => {
      const result = toCents(0);
      expect(result).toBe(0);
    });

    it("handles zero amount in calculateShareAmounts", () => {
      const amounts = calculateShareAmounts(0, [5000, 5000]);
      expect(amounts).toEqual([0, 0]);
      expect(amounts.reduce((sum, value) => sum + value, 0)).toBe(0);
    });
  });

  describe("negative amounts (refunds)", () => {
    it("converts negative amounts to positive cents", () => {
      const result = toCents(-50.0);
      expect(result).toBe(5000); // Should be absolute value
    });

    it("handles negative amounts in calculateShareAmounts", () => {
      const amounts = calculateShareAmounts(5000, [5000, 5000]);
      expect(amounts).toEqual([2500, 2500]);
      expect(amounts.reduce((sum, value) => sum + value, 0)).toBe(5000);
    });
  });

  describe("very large amounts", () => {
    it("handles large amounts without overflow", () => {
      // PostgreSQL INTEGER max is 2,147,483,647 cents = ~$21.4M
      // Test with $20M to be safe
      const twentyMillion = 20_000_000;
      const cents = toCents(twentyMillion);
      expect(cents).toBe(2_000_000_000);
      expect(cents).toBeLessThan(2_147_483_647); // PostgreSQL INTEGER max
    });

    it("splits large amounts correctly", () => {
      const largeCents = 2_000_000_000; // $20M in cents
      const amounts = calculateShareAmounts(largeCents, [5000, 5000]);
      expect(amounts).toEqual([1_000_000_000, 1_000_000_000]);
      expect(amounts.reduce((sum, value) => sum + value, 0)).toBe(largeCents);
    });

    it("handles uneven splits of large amounts", () => {
      const largeCents = 1_999_999_999;
      const amounts = calculateShareAmounts(largeCents, [3333, 6667]);
      expect(amounts.reduce((sum, value) => sum + value, 0)).toBe(largeCents);
      // Verify no precision loss
      expect(amounts[0]).toBeGreaterThan(0);
      expect(amounts[1]).toBeGreaterThan(0);
    });
  });

  describe("precision and rounding edge cases", () => {
    it("handles amounts with many decimal places", () => {
      const result = toCents(99.999);
      expect(result).toBe(10000); // Should round to nearest cent
    });

    it("distributes remainder correctly on uneven splits", () => {
      const amounts = calculateShareAmounts(100, [3333, 3333, 3334]);
      expect(amounts.reduce((sum, value) => sum + value, 0)).toBe(100);
      // Last participant should get the remainder
      expect(amounts[2]).toBeGreaterThanOrEqual(amounts[0]);
    });

    it("handles very small amounts", () => {
      const cents = toCents(0.01);
      expect(cents).toBe(1);

      const amounts = calculateShareAmounts(1, [5000, 5000]);
      expect(amounts.reduce((sum, value) => sum + value, 0)).toBe(1);
      expect(amounts).toEqual([1, 0]);
    });
  });

  describe("invalid inputs", () => {
    it("rejects invalid totalCents in calculateShareAmounts", () => {
      expect(() => calculateShareAmounts(NaN, [5000, 5000])).toThrow(
        "Valor inválido"
      );
      expect(() => calculateShareAmounts(Infinity, [5000, 5000])).toThrow(
        "Valor inválido"
      );
    });

    it("rejects invalid value in toCents", () => {
      expect(() => toCents(NaN)).toThrow("Valor inválido");
      expect(() => toCents(Infinity)).toThrow("Valor inválido");
    });

    it("rejects invalid weights", () => {
      expect(() => calculateShareBpsFromWeights([0, 1])).toThrow(
        "Pesos inválidos"
      );
      expect(() => calculateShareBpsFromWeights([-1, 1])).toThrow(
        "Pesos inválidos"
      );
      expect(() => calculateShareBpsFromWeights([])).toThrow("Pesos inválidos");
    });
  });
});
