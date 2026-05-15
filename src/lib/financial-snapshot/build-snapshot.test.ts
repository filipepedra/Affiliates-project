import {
  buildFinancialSnapshot,
  buildRetentionWindowForUser,
  cleanupOldUserFinancialSnapshots,
  type BuildSnapshotInput,
  type SnapshotTransaction,
} from "./build-snapshot";
import { prisma } from "@/lib/prisma";

type PrismaClientParam = typeof prisma;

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

  test("groups bank account breakdowns by accountDbId", () => {
    const snapshot = build({
      transactions: [
        tx({
          id: "tx-a",
          amount: 10,
          accountId: "shared-external-account",
          accountDbId: "account-db-a",
          bankName: null,
        }),
        tx({
          id: "tx-b",
          amount: 20,
          accountId: "shared-external-account",
          accountDbId: "account-db-b",
          bankName: null,
        }),
      ],
      accountInstitutionLookup: new Map([
        ["account-db-a", "Bank A"],
        ["account-db-b", "Bank B"],
      ]),
    });

    expect(snapshot.accountBreakdown).toHaveLength(2);
    expect(snapshot.accountBreakdown).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountId: "shared-external-account",
          accountDbId: "account-db-a",
          institutionName: "Bank A",
          totalExpensesCents: 1000,
        }),
        expect.objectContaining({
          accountId: "shared-external-account",
          accountDbId: "account-db-b",
          institutionName: "Bank B",
          totalExpensesCents: 2000,
        }),
      ])
    );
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

  test("dataAsOf reflects latest transaction timestamp, not periodEnd", () => {
    const txDate = new Date("2026-04-20T10:00:00.000Z");
    const periodEnd = new Date("2026-05-01T03:00:00.000Z");
    const snapshot = build({
      periodEnd,
      transactions: [tx({ transactionDateTime: txDate })],
    });
    expect(snapshot.dataAsOf).toEqual(txDate);
    expect(snapshot.dataAsOf).not.toEqual(periodEnd);
  });

  test("dataAsOf falls back to periodStart when there are no transactions", () => {
    const periodStart = new Date("2026-04-01T03:00:00.000Z");
    const snapshot = build({ periodStart, transactions: [] });
    expect(snapshot.dataAsOf).toEqual(periodStart);
  });

  test("expenseDeltaPercent is undefined when previousTotalExpensesCents is zero", () => {
    const snapshot = build({
      transactions: [tx({ amount: 50 })],
      previousTotalExpensesCents: 0n,
    });
    expect(snapshot.expenseDeltaPercent).toBeUndefined();
    expect(snapshot.expenseDeltaCents).toBe(5000n - 0n);
  });
});

describe("cleanupOldUserFinancialSnapshots", () => {
  test("deletes rows outside the retention window per granularity", async () => {
    const deleteMany = jest.fn().mockResolvedValue({ count: 3 });
    const deleted = await cleanupOldUserFinancialSnapshots({
      userId: "user-1",
      now: new Date("2026-04-29T12:00:00.000Z"),
      prismaClient: {
        userFinancialSnapshot: { deleteMany },
      } as unknown as PrismaClientParam,
    });
    expect(deleted).toBe(12);
    expect(deleteMany).toHaveBeenCalledTimes(4);
    expect(deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: "user-1",
          periodKey: expect.objectContaining({ notIn: expect.any(Array) }),
        }),
      })
    );
  });
});

describe("buildRetentionWindowForUser", () => {
  function makeUpsert() {
    return jest.fn().mockResolvedValue({});
  }
  function makeFindMany(rows: unknown[] = []) {
    return jest.fn().mockResolvedValue(rows);
  }

  function makeSnapshotClient(overrides: Record<string, jest.Mock> = {}) {
    return {
      unifiedTransactions: { findMany: makeFindMany() },
      userFinancialSnapshot: {
        findMany: makeFindMany(),
        upsert: makeUpsert(),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        ...overrides,
      },
      userAccountAccess: { findMany: makeFindMany() },
      creditCard: { findMany: makeFindMany() },
    } as unknown as PrismaClientParam;
  }

  test("cleanup runs after all builds succeed", async () => {
    const callOrder: string[] = [];
    const upsert = jest.fn().mockImplementation(() => {
      callOrder.push("upsert");
      return Promise.resolve({});
    });
    const deleteMany = jest.fn().mockImplementation(() => {
      callOrder.push("deleteMany");
      return Promise.resolve({ count: 0 });
    });

    await buildRetentionWindowForUser({
      userId: "user-1",
      targetPeriods: [{ granularity: "DAY", periodKey: "2026-04-29" }],
      reason: "test",
      now: new Date("2026-04-29T12:00:00.000Z"),
      prismaClient: makeSnapshotClient({ upsert, deleteMany }),
    });

    expect(callOrder.indexOf("upsert")).toBeLessThan(
      callOrder.indexOf("deleteMany")
    );
  });

  test("cleanup does not run when a build throws", async () => {
    const deleteMany = jest.fn();

    await expect(
      buildRetentionWindowForUser({
        userId: "user-1",
        targetPeriods: [{ granularity: "DAY", periodKey: "2026-04-29" }],
        reason: "test",
        now: new Date("2026-04-29T12:00:00.000Z"),
        prismaClient: makeSnapshotClient({
          upsert: jest.fn().mockRejectedValue(new Error("db error")),
          deleteMany,
        }),
      })
    ).rejects.toThrow("db error");

    expect(deleteMany).not.toHaveBeenCalled();
  });

  test("upsert update branch sets nullable fields to null when absent", async () => {
    const upsert = makeUpsert();

    await buildRetentionWindowForUser({
      userId: "user-1",
      targetPeriods: [{ granularity: "DAY", periodKey: "2026-04-29" }],
      reason: "test",
      now: new Date("2026-04-29T12:00:00.000Z"),
      prismaClient: makeSnapshotClient({ upsert }),
    });

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          previousTotalExpensesCents: null,
          expenseDeltaCents: null,
          expenseDeltaPercent: null,
          threeMonthAvgCents: null,
        }),
      })
    );
  });
});
