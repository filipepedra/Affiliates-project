import {
  runBuildUserFinancialSnapshot,
  runDailySnapshotRebuild,
} from "../build-user-financial-snapshot";
import { prisma } from "@/lib/prisma";

type PrismaClientParam = typeof prisma;

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
  captureMessage: jest.fn(),
  withScope: jest.fn((callback: (scope: { setUser: jest.Mock }) => void) =>
    callback({ setUser: jest.fn() })
  ),
}));

describe("build-user-financial-snapshot inngest helpers", () => {
  test("rebuilds explicit target periods", async () => {
    const buildRetentionWindowForUser = jest.fn().mockResolvedValue({
      periodsBuilt: 1,
      deletedRows: 0,
      durationMs: 5,
    });
    const result = await runBuildUserFinancialSnapshot(
      {
        userId: "user-1",
        reason: "manual_backfill",
        targetPeriods: [{ granularity: "MONTH", periodKey: "2026-04" }],
      },
      {
        buildRetentionWindowForUser,
        now: () => new Date("2026-04-29T12:00:00.000Z"),
        captureException: jest.fn(),
      }
    );
    expect(result.success).toBe(true);
    expect(buildRetentionWindowForUser).toHaveBeenCalledWith({
      userId: "user-1",
      targetPeriods: [{ granularity: "MONTH", periodKey: "2026-04" }],
      reason: "manual_backfill",
      now: new Date("2026-04-29T12:00:00.000Z"),
    });
  });

  test("rebuilds full retention window when no target periods are provided", async () => {
    const buildRetentionWindowForUser = jest.fn().mockResolvedValue({
      periodsBuilt: 58,
      deletedRows: 0,
      durationMs: 5,
    });
    const result = await runBuildUserFinancialSnapshot(
      {
        userId: "user-1",
        reason: "sync_completed",
      },
      {
        buildRetentionWindowForUser,
        now: () => new Date("2026-04-29T12:00:00.000Z"),
        captureException: jest.fn(),
      }
    );
    expect(result.periodsBuilt).toBe(58);
    expect(buildRetentionWindowForUser).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        reason: "sync_completed",
        targetPeriods: undefined,
      })
    );
  });

  test("captures and rethrows rebuild failures", async () => {
    const captureException = jest.fn();
    const error = new Error("builder failed");
    await expect(
      runBuildUserFinancialSnapshot(
        {
          userId: "user-1",
          reason: "daily_cron",
        },
        {
          buildRetentionWindowForUser: jest.fn().mockRejectedValue(error),
          now: () => new Date("2026-04-29T12:00:00.000Z"),
          captureException,
        }
      )
    ).rejects.toThrow("builder failed");
    expect(captureException).toHaveBeenCalledWith(
      error,
      expect.objectContaining({
        tags: expect.objectContaining({
          domain: "financial_snapshot",
          stage: "inngest.rebuild",
        }),
      })
    );
  });

  test("daily rebuild selects users with authorised consents", async () => {
    const findMany = jest
      .fn()
      .mockResolvedValue([{ id: "user-1" }, { id: "user-2" }]);
    const enqueueFinancialSnapshotRebuildBatch = jest.fn().mockResolvedValue(2);

    const result = await runDailySnapshotRebuild({
      prisma: { user: { findMany } } as unknown as PrismaClientParam,
      enqueueFinancialSnapshotRebuildBatch,
      captureException: jest.fn(),
    });

    expect(result).toEqual({ usersSelected: 2, enqueued: 2 });
    expect(findMany).toHaveBeenCalledWith({
      where: { consents: { some: { status: "AUTHORISED" } } },
      select: { id: true },
    });
    expect(enqueueFinancialSnapshotRebuildBatch).toHaveBeenCalledWith(
      [
        { userId: "user-1", reason: "daily_cron" },
        { userId: "user-2", reason: "daily_cron" },
      ],
      { stage: "daily-snapshot-rebuild" }
    );
  });

  test("daily rebuild reflects partial batch enqueue count", async () => {
    const findMany = jest
      .fn()
      .mockResolvedValue([{ id: "user-1" }, { id: "user-2" }]);
    const enqueueFinancialSnapshotRebuildBatch = jest.fn().mockResolvedValue(1);

    const result = await runDailySnapshotRebuild({
      prisma: { user: { findMany } } as unknown as PrismaClientParam,
      enqueueFinancialSnapshotRebuildBatch,
      captureException: jest.fn(),
    });

    expect(result).toEqual({ usersSelected: 2, enqueued: 1 });
  });

  test("daily rebuild captures fatal selection failures", async () => {
    const captureException = jest.fn();
    const error = new Error("database unavailable");

    await expect(
      runDailySnapshotRebuild({
        prisma: {
          user: { findMany: jest.fn().mockRejectedValue(error) },
        } as unknown as PrismaClientParam,
        enqueueFinancialSnapshotRebuildBatch: jest.fn(),
        captureException,
      })
    ).rejects.toThrow("database unavailable");

    expect(captureException).toHaveBeenCalledWith(
      error,
      expect.objectContaining({
        tags: expect.objectContaining({
          domain: "financial_snapshot",
          stage: "daily-snapshot-rebuild",
        }),
      })
    );
  });
});
