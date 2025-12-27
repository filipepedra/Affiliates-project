import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";
import { prisma } from "@/lib/prisma";

export async function requireUser() {
  try {
    const session = await auth();
    if (!session?.userId) {
      return {
        error: new NextResponse("Não autorizado", { status: 401 }),
      } as const;
    }

    const user = await prisma.user.findUnique({
      where: { clerkId: session.userId },
      select: { id: true, email: true, name: true },
    });

    if (!user) {
      return {
        error: new NextResponse("Usuário não encontrado", { status: 404 }),
      } as const;
    }

    return { user } as const;
  } catch (error) {
    Sentry.captureException(error, {
      tags: {
        action: "require_user",
      },
    });
    return {
      error: new NextResponse("Erro de autenticação", { status: 401 }),
    } as const;
  }
}
