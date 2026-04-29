import * as Sentry from "@sentry/nextjs";
import { type SnapshotGranularity } from "@prisma/client";
import { inngest } from "../client";
import { prisma } from "@/lib/prisma";
import {
  buildRetentionWindowForUser,
  resolveTargetPeriods,
} from "@/lib/financial-snapshot/build-snapshot";
import { enqueueFinancialSnapshotRebuildNonFatal } from "@/lib/financial-snapshot/build-snapshot-triggers";
import { type SnapshotRebuildReason } from "@/lib/financial-snapshot/snapshot-types";

export interface SnapshotRebuildEventData {
  userId: string;
  reason: SnapshotRebuildReason;
  targetPeriods?: Array<{
    granularity: SnapshotGranularity;
    periodKey: string;
  }>;
}

export interface BuildUserFinancialSnapshotDeps {
  buildRetentionWindowForUser: typeof buildRetentionWindowForUser;
  now: () => Date;
  captureException: typeof Sentry.captureException;
}

export async function runBuildUserFinancialSnapshot(
  data: SnapshotRebuildEventData,
  deps: BuildUserFinancialSnapshotDeps = {
    buildRetentionWindowForUser,
    now: () => new Date(),
    captureException: Sentry.captureException,
  }
) {
  const now = deps.now();
  const periods = resolveTargetPeriods(data.targetPeriods, now);
  const startedAt = Date.now();

  try {
    const result = await deps.buildRetentionWindowForUser({
      userId: data.userId,
      targetPeriods: data.targetPeriods,
      reason: data.reason,
      now,
    });
    const durationMs = Date.now() - startedAt;

    console.info("financial_snapshot_inngest_completed", {
      userId: data.userId,
      reason: data.reason,
      periodsBuilt: result.periodsBuilt,
      durationMs,
    });

    return {
      success: true,
      periodsBuilt: result.periodsBuilt,
      deletedRows: result.deletedRows,
      durationMs,
    };
  } catch (error) {
    deps.captureException(error, {
      tags: {
        domain: "financial_snapshot",
        stage: "inngest.rebuild",
        reason: data.reason,
      },
      extra: {
        userId: data.userId,
        targetPeriods: data.targetPeriods?.length ?? null,
        resolvedPeriods: periods.length,
      },
    });
    throw error;
  }
}

export interface DailySnapshotRebuildDeps {
  prisma: typeof prisma;
  enqueueFinancialSnapshotRebuildNonFatal: typeof enqueueFinancialSnapshotRebuildNonFatal;
  captureException: typeof Sentry.captureException;
}

export async function runDailySnapshotRebuild(
  deps: DailySnapshotRebuildDeps = {
    prisma,
    enqueueFinancialSnapshotRebuildNonFatal,
    captureException: Sentry.captureException,
  }
) {
  try {
    const users = await deps.prisma.user.findMany({
      where: {
        consents: {
          some: { status: "AUTHORISED" },
        },
      },
      select: { id: true },
    });

    let enqueued = 0;
    for (const user of users) {
      const ok = await deps.enqueueFinancialSnapshotRebuildNonFatal(
        {
          userId: user.id,
          reason: "daily_cron",
        },
        { stage: "daily-snapshot-rebuild" }
      );
      if (ok) enqueued += 1;
    }

    console.info("financial_snapshot_daily_rebuild_enqueued", {
      usersSelected: users.length,
      enqueued,
    });

    return { usersSelected: users.length, enqueued };
  } catch (error) {
    deps.captureException(error, {
      tags: {
        domain: "financial_snapshot",
        stage: "daily-snapshot-rebuild",
      },
    });
    throw error;
  }
}

export const buildUserFinancialSnapshot = inngest.createFunction(
  {
    id: "build-user-financial-snapshot",
    name: "Build User Financial Snapshot",
    retries: 2,
    concurrency: {
      limit: 1,
      key: "event.data.userId",
    },
  },
  { event: "snapshot/rebuild.requested" },
  async ({ event }) =>
    runBuildUserFinancialSnapshot(event.data as SnapshotRebuildEventData)
);

export const dailySnapshotRebuild = inngest.createFunction(
  {
    id: "daily-snapshot-rebuild",
    name: "Daily Financial Snapshot Rebuild",
    retries: 1,
  },
  { cron: "30 7 * * *" },
  async () => runDailySnapshotRebuild()
);
