import * as Sentry from "@sentry/nextjs";
import { type SnapshotGranularity } from "@prisma/client";
import { inngest } from "../client";
import { prisma } from "@/lib/prisma";
import { buildRetentionWindowForUser } from "@/lib/financial-snapshot/build-snapshot";
import {
  enqueueFinancialSnapshotRebuildBatch,
  type SnapshotRebuildRequest,
} from "@/lib/financial-snapshot/build-snapshot-triggers";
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
    Sentry.withScope(scope => {
      scope.setUser({ id: data.userId });
      deps.captureException(error, {
        tags: {
          domain: "financial_snapshot",
          stage: "inngest.rebuild",
          reason: data.reason,
        },
        extra: {
          targetPeriods: data.targetPeriods?.length ?? null,
        },
      });
    });
    throw error;
  }
}

export interface DailySnapshotRebuildDeps {
  prisma: typeof prisma;
  enqueueFinancialSnapshotRebuildBatch: (
    requests: SnapshotRebuildRequest[],
    context: { stage: string }
  ) => Promise<number>;
  captureException: typeof Sentry.captureException;
}

export async function runDailySnapshotRebuild(
  deps: DailySnapshotRebuildDeps = {
    prisma,
    enqueueFinancialSnapshotRebuildBatch,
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

    const requests: SnapshotRebuildRequest[] = users.map(user => ({
      userId: user.id,
      reason: "daily_cron",
    }));

    const enqueued = await deps.enqueueFinancialSnapshotRebuildBatch(requests, {
      stage: "daily-snapshot-rebuild",
    });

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
