import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { SyncMode, SyncTrigger } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import { enqueueSyncJob } from "@/open-finance/enqueue-sync-job";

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

  try {
    const result = await enqueueSyncJob({
      userId: dbUser.id,
      mode,
      trigger: SyncTrigger.CLIENT,
    });

    const responseStatus = result.enqueued ? 201 : 200;
    return NextResponse.json({ jobId: result.jobId, status: result.status }, { status: responseStatus });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to enqueue";
    Sentry.captureException(error, { extra: { userId: dbUser.id, trigger: SyncTrigger.CLIENT } });
    return NextResponse.json({ error: "Sync unavailable" }, { status: 503, statusText: message });
  }
}
