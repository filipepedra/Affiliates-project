import {
  buildFinancialSnapshot,
  type BuildSnapshotInput,
  type SnapshotTransaction,
} from "./build-snapshot";

const tx = (
  overrides: Partial<SnapshotTransaction> = {}
): SnapshotTransaction => ({
  id: "tx-id",
  sourceType: "ACCOUNT",
  transactionId: `tx-${Math.random()}`,
  amount: 10,
  brazilianAmount: null,
  transactionDateTime: new Date("2026-04-10T12:00:00.000Z"),
  creditDebitType: "DEBITO",
  category: "Alimentação",
  accountId: "acc-1",
  bankName: "Bank A",
  isInstallment: false,
  chargeIdentificator: null,
  ...overrides,
});

function build(overrides: Partial<BuildSnapshotInput> = {}) {
  return buildFinancialSnapshot({
    userId: "user-1",
    granularity: "MONTH",
    periodKey: "2026-04",
    periodStart: new Date("2026-04-01T03:00:00.000Z"),
    periodEnd: new Date("2026-05-01T03:00:00.000Z"),
    transactions: [],
    computedAt: new Date("2026-04-29T12:00:00.000Z"),
    ...overrides,
  });
}

describe("buildFinancialSnapshot", () => {
  test("produces a zero-valued empty-period snapshot", () => {
    const snapshot = build();
    expect(snapshot.totalExpensesCents).toBe(0n);
    expect(snapshot.totalIncomeCents).toBe(0n);
    expect(snapshot.netCashFlowCents).toBe(0n);
    expect(snapshot.categoryBreakdown).toEqual([]);
  });

  test("uses brazilianAmount before amount and absolute cents", () => {
    const snapshot = build({
      transactions: [tx({ brazilianAmount: -12.345, amount: 999 })],
    });
    expect(snapshot.totalExpensesCents).toBe(1235n);
  });

  test("aggregates debit transactions as expenses", () => {
    const snapshot = build({
      transactions: [tx({ amount: 10 }), tx({ amount: 15 })],
    });
    expect(snapshot.totalExpensesCents).toBe(2500n);
    expect(snapshot.netCashFlowCents).toBe(-2500n);
  });

  test("aggregates credit transactions as income", () => {
    const snapshot = build({
      transactions: [tx({ amount: 20, creditDebitType: "CREDITO" })],
    });
    expect(snapshot.totalIncomeCents).toBe(2000n);
    expect(snapshot.netCashFlowCents).toBe(2000n);
  });

  test("normalizes category display labels", () => {
    const snapshot = build({ transactions: [tx({ category: "Alimentação" })] });
    expect(snapshot.categoryBreakdown[0].category).toBe("Restaurantes e bares");
  });

  test("tracks uncategorized category with canonical display label", () => {
    const snapshot = build({ transactions: [tx({ category: null })] });
    expect(snapshot.categoryBreakdown[0].category).toBe("Outros");
  });

  test("prefers transaction bankName in account breakdown", () => {
    const snapshot = build({
      transactions: [tx({ bankName: "Transaction Bank", accountId: "acc-1" })],
      accountInstitutionLookup: new Map([["acc-1", "Lookup Bank"]]),
    });
    expect(snapshot.accountBreakdown[0].institutionName).toBe(
      "Transaction Bank"
    );
  });

  test("falls back to account lookup for institution metadata", () => {
    const snapshot = build({
      transactions: [tx({ bankName: null, accountId: "acc-1" })],
      accountInstitutionLookup: new Map([["acc-1", "Lookup Bank"]]),
    });
    expect(snapshot.accountBreakdown[0].institutionName).toBe("Lookup Bank");
  });

  test("computes previous-period expense delta", () => {
    const snapshot = build({
      transactions: [tx({ amount: 30 })],
      previousTotalExpensesCents: 1000n,
    });
    expect(snapshot.expenseDeltaCents).toBe(2000n);
    expect(snapshot.expenseDeltaPercent).toBe(2);
  });

  test("computes three-month average only when three prior monthly totals exist", () => {
    const snapshot = build({
      previousThreeMonthExpenseTotals: [900n, 1200n, 1500n],
    });
    expect(snapshot.threeMonthAvgCents).toBe(1200n);
    const missing = build({ previousThreeMonthExpenseTotals: [900n, 1200n] });
    expect(missing.threeMonthAvgCents).toBeUndefined();
  });

  test("computes future installments for month and dedupes chargeIdentificator", () => {
    const snapshot = build({
      futureTransactions: [
        tx({
          amount: 50,
          isInstallment: true,
          category: "Compras",
          chargeIdentificator: 123,
        }),
        tx({
          amount: 50,
          isInstallment: true,
          category: "Compras",
          chargeIdentificator: 123,
        }),
      ],
    });
    expect(snapshot.futureInstallments).toEqual([
      {
        category: "Compras",
        totalExpensesCents: 5000,
        transactionCount: 1,
      },
    ]);
  });

  test("computes intra-period pattern in four slots", () => {
    const snapshot = build({
      transactions: [
        tx({ transactionDateTime: new Date("2026-04-02T12:00:00.000Z") }),
        tx({ transactionDateTime: new Date("2026-04-15T12:00:00.000Z") }),
      ],
    });
    expect(
      snapshot.intraPeriodPattern?.map(item => item.transactionCount)
    ).toEqual([1, 0, 1, 0]);
  });
});
