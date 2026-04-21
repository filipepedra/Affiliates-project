/** @jest-environment node */

import { prisma } from "@/lib/prisma";
import {
  resolveLatestWeeklyAnalysisSelection,
} from "./weekly-analysis-manual-trigger";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    unifiedTransactions: {
      count: jest.fn(),
    },
  },
}));

const mockedPrisma = prisma as unknown as {
  unifiedTransactions: {
    count: jest.Mock;
  };
};

describe("weekly analysis manual trigger helpers", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("selects the latest complete week that has movement", async () => {
    mockedPrisma.unifiedTransactions.count.mockImplementation(
      async ({ where }: { where: { transactionDate: { gte: Date } } }) => {
        const periodStart = where.transactionDate.gte.toISOString();
        return periodStart.startsWith("2026-04-13") ? 3 : 0;
      }
    );

    const selection = await resolveLatestWeeklyAnalysisSelection({
      userId: "user-1",
      now: new Date("2026-04-22T12:00:00.000Z"),
      lookbackWeeks: 4,
    });

    expect(selection.hasMovement).toBe(true);
    expect(selection.periodKey).toBe("2026-04-13");
  });

  it("falls back to the last complete week when there is no movement", async () => {
    mockedPrisma.unifiedTransactions.count.mockResolvedValue(0);

    const selection = await resolveLatestWeeklyAnalysisSelection({
      userId: "user-1",
      now: new Date("2026-04-22T12:00:00.000Z"),
      lookbackWeeks: 2,
    });

    expect(selection.hasMovement).toBe(false);
    expect(selection.periodKey).toBe("2026-04-13");
  });
});
