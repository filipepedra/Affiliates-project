import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authResult = await requireUser({ request });
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;
  if (!user.email) {
    return NextResponse.json(
      { success: false, error: "E-mail do usuário ausente" },
      { status: 400 }
    );
  }

  const invitations = await prisma.splitGroupInvitation.findMany({
    where: {
      email: { equals: user.email, mode: "insensitive" },
      status: "PENDING",
      group: { deletedAt: null },
    },
    include: {
      group: {
        select: { id: true, name: true, icon: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ success: true, data: invitations });
}
