import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import * as Sentry from "@sentry/nextjs";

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
    Sentry.captureException(error, { extra: { userId: session.userId } });
    return NextResponse.json(
      { error: "Latest sync job unavailable" },
      { status: 503, statusText: message }
    );
  }
}
