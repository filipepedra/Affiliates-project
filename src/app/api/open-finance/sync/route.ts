import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { SyncTrigger } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import { enqueueSyncJob } from "@/open-finance/enqueue-sync-job";

export async function POST() {
  const session = await auth();
  if (!session?.userId) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const dbUser = await prisma.user.findUnique({
    where: { clerkId: session.userId },
  });
  if (!dbUser) {
    return new NextResponse("User not found", { status: 404 });
  }

  const cpfNumbers = dbUser.cpf ? dbUser.cpf.replace(/\D/g, "") : null;
  if (!cpfNumbers) {
    return NextResponse.json(
      { error: "User missing CPF; cannot start sync" },
      { status: 400 }
    );
  }

  try {
    const result = await enqueueSyncJob({
      userId: dbUser.id,
      trigger: SyncTrigger.CLIENT,
    });

    const responseStatus = result.enqueued ? 201 : 200;
    return NextResponse.json(
      { jobId: result.jobId, status: result.status },
      { status: responseStatus }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to enqueue";
    Sentry.captureException(error, {
      extra: { userId: dbUser.id, trigger: SyncTrigger.CLIENT },
    });
    return NextResponse.json(
      { error: "Sync unavailable" },
      { status: 503, statusText: message }
    );
  }
}
