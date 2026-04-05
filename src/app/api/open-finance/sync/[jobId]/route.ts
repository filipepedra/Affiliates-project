import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { sanitizeSyncJobClientState } from "@/lib/serializers/sync-job";
import {
  getUncategorizedTransactionsWhere,
  projectSyncJobForClient,
} from "@/lib/sync-job-progress";

export async function GET(
  _request: Request,
  { params }: { params: { jobId: string } }
) {
  const session = await auth();
  if (!session?.userId) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const job = await prisma.syncJob.findUnique({ where: { id: params.jobId } });
  if (!job) {
    return new NextResponse("Not found", { status: 404 });
  }

  const user = await prisma.user.findUnique({ where: { id: job.userId } });
  if (!user || user.clerkId !== session.userId) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  const remainingCategorizationCount =
    job.step === "categorization-enqueued"
      ? await prisma.unifiedTransactions.count({
          where: getUncategorizedTransactionsWhere(user.id),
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
    jobId: job.id,
    status: projectedJob.status,
    step: projectedJob.step,
    progressPct: projectedJob.progressPct,
    meta: clientState.meta,
    error: clientState.error,
    message: clientState.message,
    categorizationPhase: projectedJob.categorizationPhase,
    startedAt: job.startedAt,
    updatedAt: job.updatedAt,
    finishedAt: job.finishedAt,
  });
}
