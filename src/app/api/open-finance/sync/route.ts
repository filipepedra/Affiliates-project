import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { inngest } from "@/inngest/client";
import { SyncJobStatus, SyncMode, SyncTrigger } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";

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

  const existing = await prisma.syncJob.findFirst({
    where: {
      userId: dbUser.id,
      status: { in: [SyncJobStatus.PENDING, SyncJobStatus.RUNNING] },
    },
    orderBy: { createdAt: "desc" },
  });

  if (existing) {
    return NextResponse.json({ jobId: existing.id, status: existing.status }, { status: 200 });
  }

  const dedupeKey = `${dbUser.id}:${mode}`;

  const job = await prisma.syncJob.create({
    data: {
      userId: dbUser.id,
      status: SyncJobStatus.PENDING,
      mode,
      trigger: SyncTrigger.MANUAL,
      dedupeKey,
      message: "Queued",
    },
  });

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
