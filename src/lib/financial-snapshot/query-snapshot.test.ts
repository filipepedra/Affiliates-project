import {
  getAgentFinancialSnapshotSummary,
  getCategoryMovingAverageCents,
  getUserFinancialSnapshot,
  listUserFinancialSnapshotsInRange,
} from "./query-snapshot";
import { prisma } from "@/lib/prisma";

type PrismaClientParam = typeof prisma;

describe("financial snapshot query helpers", () => {
  test("fetches exact snapshot by unique period key", async () => {
    const findUnique = jest.fn().mockResolvedValue({ id: "snap-1" });
    const result = await getUserFinancialSnapshot({
      userId: "user-1",
      granularity: "MONTH",
      periodKey: "2026-04",
      prismaClient: {
        userFinancialSnapshot: { findUnique },
      } as unknown as PrismaClientParam,
    });
    expect(result).toEqual({ id: "snap-1" });
    expect(findUnique).toHaveBeenCalledWith({
      where: {
        userId_granularity_periodKey: {
          userId: "user-1",
          granularity: "MONTH",
          periodKey: "2026-04",
        },
      },
    });
  });

  test("lists snapshots in date range ordered ascending", async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    await listUserFinancialSnapshotsInRange({
      userId: "user-1",
      granularity: "WEEK",
      periodStart: new Date("2026-04-01T00:00:00.000Z"),
      periodEnd: new Date("2026-05-01T00:00:00.000Z"),
      prismaClient: {
        userFinancialSnapshot: { findMany },
      } as unknown as PrismaClientParam,
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { periodStart: "asc" } })
    );
  });

  test("computes category moving average from monthly snapshots", async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        categoryBreakdown: [{ category: "Compras", totalExpensesCents: 1000 }],
      },
      {
        categoryBreakdown: [{ category: "Compras", totalExpensesCents: 3000 }],
      },
    ]);
    const average = await getCategoryMovingAverageCents({
      userId: "user-1",
      category: "Compras",
      months: 2,
      prismaClient: {
        userFinancialSnapshot: { findMany },
      } as unknown as PrismaClientParam,
    });
    expect(average).toBe(2000);
  });

  test("returns undefined moving average when no rows exist", async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    await expect(
      getCategoryMovingAverageCents({
        userId: "user-1",
        category: "Compras",
        months: 2,
        prismaClient: {
          userFinancialSnapshot: { findMany },
        } as unknown as PrismaClientParam,
      })
    ).resolves.toBeUndefined();
  });

  test("returns agent-ready summary with top categories and accounts", async () => {
    const findUnique = jest.fn().mockResolvedValue({
      userId: "user-1",
      granularity: "MONTH",
      periodKey: "2026-04",
      totalIncomeCents: 5000n,
      totalExpensesCents: 3000n,
      netCashFlowCents: 2000n,
      transactionCount: 2,
      schemaVersion: "1",
      categoryBreakdown: [
        { category: "A", totalExpensesCents: 1000 },
        { category: "B", totalExpensesCents: 3000 },
      ],
      accountBreakdown: [
        { accountId: "1", totalExpensesCents: 2000 },
        { accountId: "2", totalExpensesCents: 4000 },
      ],
    });
    const summary = await getAgentFinancialSnapshotSummary({
      userId: "user-1",
      granularity: "MONTH",
      periodKey: "2026-04",
      prismaClient: {
        userFinancialSnapshot: { findUnique },
      } as unknown as PrismaClientParam,
    });
    expect(summary?.totalExpensesCents).toBe(3000);
    expect(summary?.topCategories[0].category).toBe("B");
    expect(summary?.topAccounts[0].accountId).toBe("2");
  });
});
