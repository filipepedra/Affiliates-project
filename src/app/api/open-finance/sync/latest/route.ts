import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { SyncTelemetry } from "@/lib/telemetry/sync-errors";
import {
  getUncategorizedTransactionsWhere,
  projectSyncJobForClient,
} from "@/lib/sync-job-progress";
import { resolveSyncJobWatchdog } from "@/lib/sync-job-watchdog";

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

    const resolvedJob = await resolveSyncJobWatchdog(job);

    const remainingCategorizationCount =
      resolvedJob.step === "categorization-enqueued"
        ? await prisma.unifiedTransactions.count({
            where: getUncategorizedTransactionsWhere(dbUser.id),
          })
        : 0;

    const projectedJob = projectSyncJobForClient({
      job: resolvedJob,
      remainingCategorizationCount,
    });

    return NextResponse.json({
      job: {
        jobId: resolvedJob.id,
        status: projectedJob.status,
        step: projectedJob.step,
        progressPct: projectedJob.progressPct,
        createdAt: resolvedJob.createdAt,
        updatedAt: resolvedJob.updatedAt,
        finishedAt: resolvedJob.finishedAt,
        error: resolvedJob.error,
        message: projectedJob.message,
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
