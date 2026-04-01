import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { sanitizeSyncJobClientState } from "@/lib/serializers/sync-job";
import { SyncTelemetry } from "@/lib/telemetry/sync-errors";
import {
  getUncategorizedTransactionsWhere,
  projectSyncJobForClient,
} from "@/lib/sync-job-progress";

export async function GET() {
  const session = await auth();
  if (!session?.userId) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  try {
    const dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });
    if (!dbUser) {
      return new NextResponse("User not found", { status: 404 });
    }

    const job = await prisma.syncJob.findFirst({
      where: { userId: dbUser.id },
      orderBy: { createdAt: "desc" },
    });

    if (!job) {
      return NextResponse.json({ job: null });
    }

    const remainingCategorizationCount =
      job.step === "categorization-enqueued"
        ? await prisma.unifiedTransactions.count({
            where: getUncategorizedTransactionsWhere(dbUser.id),
          })
        : 0;

    const projectedJob = projectSyncJobForClient({
      job,
      remainingCategorizationCount,
    });
    const clientState = sanitizeSyncJobClientState({
      status: projectedJob.status,
      message: projectedJob.message,
      meta: job.meta,
    });

    return NextResponse.json({
      job: {
        jobId: job.id,
        status: projectedJob.status,
        step: projectedJob.step,
        progressPct: projectedJob.progressPct,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
        finishedAt: job.finishedAt,
        error: clientState.error,
        message: clientState.message,
        categorizationPhase: projectedJob.categorizationPhase,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load";
    SyncTelemetry.captureUserError(
      session.userId,
      error,
      { stage: "api-open-finance-sync-latest" },
      "non-fatal"
    );
    return NextResponse.json(
      { error: "Latest sync job unavailable" },
      { status: 503, statusText: message }
    );
  }
}
