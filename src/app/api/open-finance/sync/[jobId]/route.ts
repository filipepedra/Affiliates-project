import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import {
  getUncategorizedTransactionsWhere,
  projectSyncJobForClient,
} from "@/lib/sync-job-progress";
import { resolveSyncJobWatchdog } from "@/lib/sync-job-watchdog";

const SAFE_META_FIELDS = new Set([
  "stepStatus",
  "consentsSynced",
  "resourcesSynced",
  "resourcesAvailableAccounts",
  "resourcesAvailableCards",
  "resourcesUnavailable",
  "resourcesRefreshFailedCount",
  "accountsSynced",
  "accountsDetailsRefreshed",
  "accountsDetailsSkippedFresh",
  "accountsSource",
  "accountsTotalForWork",
  "accountBalancesSynced",
  "accountBalancesFailed",
  "accountTransactionsSynced",
  "creditCardsSynced",
  "creditCardsDetailsRefreshed",
  "creditCardsDetailsSkippedFresh",
  "creditCardsSource",
  "creditCardsTotalForWork",
  "billsSynced",
  "creditCardLimitsSynced",
  "creditCardLimitsFailed",
  "creditCardTransactionsSynced",
  "categorizationTotal",
  "categorizationRetriesExhausted",
  "categorizationFailureReason",
  "categorizationFailedAt",
  "categorizationRemainingAfterRetries",
]);

function sanitizeMeta(meta: unknown) {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) {
    return null;
  }
  const safeMeta: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (SAFE_META_FIELDS.has(key)) {
      safeMeta[key] = value;
    }
  }
  return Object.keys(safeMeta).length > 0 ? safeMeta : null;
}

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

  const resolvedJob = await resolveSyncJobWatchdog(job);

  const remainingCategorizationCount =
    resolvedJob.step === "categorization-enqueued"
      ? await prisma.unifiedTransactions.count({
          where: getUncategorizedTransactionsWhere(user.id),
        })
      : 0;

  const projectedJob = projectSyncJobForClient({
    job: resolvedJob,
    remainingCategorizationCount,
  });

  return NextResponse.json({
    jobId: resolvedJob.id,
    status: projectedJob.status,
    step: projectedJob.step,
    progressPct: projectedJob.progressPct,
    meta: sanitizeMeta(resolvedJob.meta),
    error: resolvedJob.error,
    message: projectedJob.message,
    categorizationPhase: projectedJob.categorizationPhase,
    startedAt: resolvedJob.startedAt,
    finishedAt: resolvedJob.finishedAt,
  });
}
