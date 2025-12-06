import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";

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
    meta: job.meta,
    error: job.error,
    message: job.message,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
  });
}
