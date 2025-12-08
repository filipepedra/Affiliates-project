import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { inngest } from "@/inngest/client";
import { SyncJobStatus, SyncMode, SyncTrigger } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import { randomUUID } from "node:crypto";

const startSchema = z.object({
  mode: z.nativeEnum(SyncMode).optional(),
});

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.userId) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const parsed = startSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const mode = parsed.data.mode ?? SyncMode.AUTO;

  const dbUser = await prisma.user.findUnique({ where: { clerkId: session.userId } });
  if (!dbUser) {
    return new NextResponse("User not found", { status: 404 });
  }

  const cpfNumbers = dbUser.cpfNumbers ?? dbUser.cpf?.replace(/\D/g, "");
  if (!cpfNumbers) {
    return NextResponse.json(
      { error: "User missing CPF; cannot start sync" },
      { status: 400 }
    );
  }

  const dedupeKey = `${dbUser.id}:${mode}`;
  const existing = await prisma.syncJob.findUnique({ where: { dedupeKey } });

  if (existing && [SyncJobStatus.PENDING, SyncJobStatus.RUNNING].includes(existing.status)) {
    return NextResponse.json({ jobId: existing.id, status: existing.status }, { status: 200 });
  }

  let job;

  try {
    // If a previous job exists, reuse the same row to satisfy the unique constraint on dedupeKey.
    job = existing
      ? await prisma.syncJob.update({
          where: { dedupeKey },
          data: {
            status: SyncJobStatus.PENDING,
            step: null,
            progressPct: 0,
            mode,
            trigger: SyncTrigger.MANUAL,
            message: "Queued",
            error: null,
            meta: {},
            startedAt: null,
            finishedAt: null,
          },
        })
      : await prisma.syncJob.create({
          data: {
            id: randomUUID(),
            userId: dbUser.id,
            status: SyncJobStatus.PENDING,
            mode,
            trigger: SyncTrigger.MANUAL,
            dedupeKey,
            message: "Queued",
          },
        });
  } catch (error) {
    // Handle race where another request created the deduped job between our check and create.
    if (error && typeof error === "object" && (error as { code?: string }).code === "P2002") {
      const fallback = await prisma.syncJob.findUnique({ where: { dedupeKey } });
      if (fallback) {
        return NextResponse.json({ jobId: fallback.id, status: fallback.status }, { status: 200 });
      }
    }
    throw error;
  }

  try {
    await inngest.send({
      name: "open-finance/sync.requested",
      data: {
        jobId: job.id,
        userId: dbUser.id,
        mode,
        trigger: SyncTrigger.MANUAL,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to enqueue";
    Sentry.captureException(error, { extra: { jobId: job.id, userId: dbUser.id } });
    await prisma.syncJob.update({
      where: { id: job.id },
      data: {
        status: SyncJobStatus.ERROR,
        error: message,
      },
    });
    return NextResponse.json({ error: "Sync unavailable" }, { status: 503 });
  }

  return NextResponse.json({ jobId: job.id, status: job.status }, { status: 201 });
}
