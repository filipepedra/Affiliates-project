import * as Sentry from "@sentry/nextjs";
import { type SnapshotGranularity } from "@prisma/client";
import { inngest } from "@/inngest/client";
import { type SnapshotRebuildReason } from "./snapshot-types";

export interface SnapshotRebuildRequest {
  userId: string;
  reason: SnapshotRebuildReason;
  targetPeriods?: Array<{
    granularity: SnapshotGranularity;
    periodKey: string;
  }>;
}

export async function enqueueFinancialSnapshotRebuild(
  request: SnapshotRebuildRequest
) {
  await inngest.send({
    name: "snapshot/rebuild.requested",
    data: request,
  });
}

export async function enqueueFinancialSnapshotRebuildNonFatal(
  request: SnapshotRebuildRequest,
  context: { stage: string; jobId?: string | null; syncRunId?: string | null }
) {
  try {
    await enqueueFinancialSnapshotRebuild(request);
    return true;
  } catch (error) {
    Sentry.captureException(error, {
      level: "warning",
      tags: {
        domain: "financial_snapshot",
        stage: context.stage,
        reason: request.reason,
      },
      extra: {
        userId: request.userId,
        jobId: context.jobId ?? null,
        syncRunId: context.syncRunId ?? null,
        targetPeriods: request.targetPeriods?.length ?? null,
      },
    });
    console.warn("financial_snapshot_rebuild_enqueue_failed", {
      userId: request.userId,
      reason: request.reason,
      stage: context.stage,
      jobId: context.jobId ?? null,
      syncRunId: context.syncRunId ?? null,
      targetPeriods: request.targetPeriods?.length ?? null,
    });
    return false;
  }
}
