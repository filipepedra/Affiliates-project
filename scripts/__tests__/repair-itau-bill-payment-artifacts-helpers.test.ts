import {
  buildRepairBillPaymentGroupKey,
  chunkRepairIds,
  parseRepairBillPaymentArtifactsArgs,
  summarizeRepairBillPaymentCandidates,
  validateRepairBillPaymentArtifactsTarget,
} from "../repair-itau-bill-payment-artifacts-helpers";

describe("repair Itaú bill payment artifact helpers", () => {
  it("parses dry-run user target args", () => {
    expect(
      parseRepairBillPaymentArtifactsArgs(["--user", "user@example.com"])
    ).toEqual({
      apply: false,
      yes: false,
      user: "user@example.com",
      allItauUsers: false,
    });
  });

  it("parses global apply args", () => {
    expect(
      parseRepairBillPaymentArtifactsArgs([
        "--all-itau-users",
        "--apply",
        "--yes",
      ])
    ).toEqual({
      apply: true,
      yes: true,
      allItauUsers: true,
    });
  });

  it("rejects unsafe or missing targets", () => {
    expect(() =>
      validateRepairBillPaymentArtifactsTarget({
        apply: true,
        yes: false,
        allItauUsers: true,
      })
    ).toThrow(/without --yes/);

    expect(() =>
      validateRepairBillPaymentArtifactsTarget({
        apply: false,
        yes: false,
        user: "user@example.com",
        allItauUsers: true,
      })
    ).toThrow(/either --user/);

    expect(() =>
      validateRepairBillPaymentArtifactsTarget({
        apply: false,
        yes: false,
        allItauUsers: false,
      })
    ).toThrow(/Missing target/);
  });

  it("builds the grouped summary key", () => {
    expect(
      buildRepairBillPaymentGroupKey({
        userId: "user-1",
        monthYear: "2026-04",
        sourceType: "credit_card",
        creditDebitType: "CREDITO",
        amountAbs: 10,
      })
    ).toBe("user-1|2026-04|credit_card|CREDITO");
  });

  it("summarizes grouped candidate counts and absolute totals deterministically", () => {
    expect(
      summarizeRepairBillPaymentCandidates([
        {
          userId: "user-2",
          monthYear: "2026-04",
          sourceType: "account",
          creditDebitType: "DEBITO",
          amountAbs: 25.126,
        },
        {
          userId: "user-1",
          monthYear: "2026-04",
          sourceType: "credit_card",
          creditDebitType: "CREDITO",
          amountAbs: 50,
        },
        {
          userId: "user-1",
          monthYear: "2026-04",
          sourceType: "credit_card",
          creditDebitType: "CREDITO",
          amountAbs: -10.125,
        },
      ])
    ).toEqual([
      {
        userId: "user-1",
        monthYear: "2026-04",
        sourceType: "credit_card",
        creditDebitType: "CREDITO",
        count: 2,
        totalAbsoluteAmount: 60.13,
      },
      {
        userId: "user-2",
        monthYear: "2026-04",
        sourceType: "account",
        creditDebitType: "DEBITO",
        count: 1,
        totalAbsoluteAmount: 25.13,
      },
    ]);
  });

  it("chunks ids with the default and explicit chunk sizes", () => {
    expect(chunkRepairIds(["1", "2", "3"], 2)).toEqual([["1", "2"], ["3"]]);

    expect(
      chunkRepairIds(Array.from({ length: 501 }, (_, index) => `${index}`))
    ).toHaveLength(2);
  });
});
