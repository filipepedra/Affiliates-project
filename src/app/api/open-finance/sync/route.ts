import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { SyncTrigger } from "@prisma/client";
import { enqueueSyncJob } from "@/open-finance/enqueue-sync-job";
import { SyncTelemetry } from "@/lib/telemetry/sync-errors";

const SYNC_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const SYNC_RATE_LIMIT_MAX = 3;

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

  const rateLimitWindowStart = new Date(Date.now() - SYNC_RATE_LIMIT_WINDOW_MS);
  const recentSyncCount = await prisma.syncJob.count({
    where: {
      userId: dbUser.id,
      trigger: SyncTrigger.CLIENT,
      createdAt: { gte: rateLimitWindowStart },
    },
  });

  if (recentSyncCount >= SYNC_RATE_LIMIT_MAX) {
    return NextResponse.json(
      {
        error:
          "Limite de sincronizações atingido. Tente novamente em alguns minutos",
      },
      { status: 429 }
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
    const errorPayload =
      error instanceof Error
        ? {
            message: error.message,
            stack:
              process.env.NODE_ENV !== "production" ? error.stack : undefined,
          }
        : { message: String(error) };
    console.error("Sync enqueue failed", {
      userId: dbUser.id,
      error: errorPayload,
    });
    SyncTelemetry.captureUserError(
      dbUser.id,
      error,
      {
        stage: "api-open-finance-sync-enqueue",
        trigger: SyncTrigger.CLIENT,
        reason: error instanceof Error ? error.message : "Failed to enqueue",
      },
      "non-fatal"
    );
    return NextResponse.json(
      { error: "Sincronização indisponível." },
      { status: 503 }
    );
  }
}
