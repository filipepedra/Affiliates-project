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

const INNGEST_BATCH_LIMIT = 100;

export async function enqueueFinancialSnapshotRebuildBatch(
  requests: SnapshotRebuildRequest[],
  context: { stage: string }
): Promise<number> {
  if (requests.length === 0) return 0;

  let enqueued = 0;
  for (let i = 0; i < requests.length; i += INNGEST_BATCH_LIMIT) {
    const batch = requests.slice(i, i + INNGEST_BATCH_LIMIT);
    try {
      await inngest.send(
        batch.map(req => ({
          name: "snapshot/rebuild.requested" as const,
          data: req,
        }))
      );
      enqueued += batch.length;
    } catch (error) {
      Sentry.captureException(error, {
        level: "warning",
        tags: { domain: "financial_snapshot", stage: context.stage },
        extra: { batchSize: batch.length },
      });
      console.warn("financial_snapshot_rebuild_batch_enqueue_failed", {
        stage: context.stage,
        batchSize: batch.length,
      });
    }
  }
  return enqueued;
}

export async function enqueueFinancialSnapshotRebuildNonFatal(
  request: SnapshotRebuildRequest,
  context: { stage: string; jobId?: string | null; syncRunId?: string | null }
) {
  try {
    await enqueueFinancialSnapshotRebuild(request);
    return true;
  } catch (error) {
    Sentry.withScope(scope => {
      scope.setUser({ id: request.userId });
      Sentry.captureException(error, {
        level: "warning",
        tags: {
          domain: "financial_snapshot",
          stage: context.stage,
          reason: request.reason,
        },
        extra: {
          jobId: context.jobId ?? null,
          syncRunId: context.syncRunId ?? null,
          targetPeriods: request.targetPeriods?.length ?? null,
        },
      });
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
