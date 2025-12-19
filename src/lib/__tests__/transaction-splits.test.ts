import {
  assertEligibleUnifiedTransaction,
  calculateShareAmounts,
  calculateShareBpsFromWeights,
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

  it("calculates share amounts that sum to total", () => {
    const amounts = calculateShareAmounts(1000, [5000, 5000]);
    expect(amounts).toEqual([500, 500]);

    const rounded = calculateShareAmounts(1000, [3333, 6667]);
    expect(rounded.reduce((sum, value) => sum + value, 0)).toBe(1000);
    expect(rounded).toEqual([333, 667]);
  });

  it("rejects ineligible transactions", () => {
    expect(() =>
      assertEligibleUnifiedTransaction({
        creditDebitType: "CREDITO",
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      })
    ).toThrow();

    expect(() =>
      assertEligibleUnifiedTransaction({
        creditDebitType: "DEBITO",
        isInstallment: true,
        isBillPayment: false,
        isInvestment: false,
      })
    ).toThrow();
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
