import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";

const SAFE_META_FIELDS = new Set([
  "stepStatus",
  "consentsSynced",
  "accountsSynced",
  "accountsSource",
  "accountsTotalForWork",
  "accountsFallbackMissingCount",
  "accountBalancesSynced",
  "accountBalancesFailed",
  "accountTransactionsSynced",
  "creditCardsSynced",
  "creditCardsSource",
  "creditCardsTotalForWork",
  "billsSynced",
  "creditCardLimitsSynced",
  "creditCardLimitsFailed",
  "creditCardTransactionsSynced",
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

  return NextResponse.json({
    jobId: job.id,
    status: job.status,
    step: job.step,
    progressPct: job.progressPct,
    meta: sanitizeMeta(job.meta),
    error: job.error,
    message: job.message,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
  });
}
