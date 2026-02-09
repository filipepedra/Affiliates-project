import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { SyncTelemetry } from "@/lib/telemetry/sync-errors";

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

    return NextResponse.json({
      job: {
        jobId: job.id,
        status: job.status,
        step: job.step,
        progressPct: job.progressPct,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
        finishedAt: job.finishedAt,
        error: job.error,
        message: job.message,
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
