/** @jest-environment node */

import * as notifications from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import {
  resolveLatestWeeklyAnalysisSelection,
  runWeeklyAnalysisManualTestForUser,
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

  it("uses runtimePeriodKey in manual idempotency for live retries", async () => {
    mockedPrisma.unifiedTransactions.count.mockResolvedValue(2);
    const runWeeklyDigestForUserSpy = jest
      .spyOn(notifications, "runWeeklyDigestForUser")
      .mockResolvedValue({
        notificationKind: "weekly_digest",
        outcome: "queued",
        run: {
          id: "run-1",
          userId: "user-1",
          status: "COMPLETED",
          triggerSource: "manual",
          notificationType: "weekly_digest",
          periodKey: "2026-04-13:manualretry:run-manual-1",
          dedupeKey:
            "notif:user-1:weekly_digest:2026-04-13:manualretry:run-manual-1",
          meta: {},
          error: null,
          startedAt: "2026-04-13T03:00:00.000Z",
          finishedAt: "2026-04-13T03:00:01.000Z",
          createdAt: "2026-04-13T03:00:00.000Z",
          updatedAt: "2026-04-13T03:00:01.000Z",
        },
        delivery: null,
        snapshot: null,
        candidates: [],
        selectedCandidates: [],
        payloads: [],
        skipReasonCodes: [],
      });

    await runWeeklyAnalysisManualTestForUser({
      userId: "user-1",
      runId: "run-manual-1",
    });

    expect(runWeeklyDigestForUserSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotency: expect.objectContaining({
          runId: "run-manual-1",
          idempotencyKey: expect.stringContaining(":manualretry:run-manual-1"),
          periodKey: expect.stringContaining(":manualretry:run-manual-1"),
        }),
      }),
      expect.any(Object)
    );

    runWeeklyDigestForUserSpy.mockRestore();
  });
});
