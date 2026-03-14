import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";

export const dynamic = "force-dynamic";

export async function GET() {
  const authResult = await requireUser();
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;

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
