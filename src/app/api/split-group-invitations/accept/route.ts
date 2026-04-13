import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { acceptInviteSchema } from "@/lib/validations/transaction-splits";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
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

  const body = await request.json();
  const parsed = acceptInviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.errors[0]?.message },
      { status: 400 }
    );
  }

  const { token } = parsed.data;

  const invitation = await prisma.splitGroupInvitation.findFirst({
    where: { token },
    include: { group: { select: { id: true, deletedAt: true } } },
  });

  if (!invitation) {
    return NextResponse.json(
      { success: false, error: "Convite não encontrado" },
      { status: 404 }
    );
  }

  if (invitation.group.deletedAt) {
    return NextResponse.json(
      { success: false, error: "Grupo não disponível" },
      { status: 410 }
    );
  }

  if (invitation.email.toLowerCase() !== user.email.toLowerCase()) {
    return NextResponse.json(
      { success: false, error: "Convite inválido para este usuário" },
      { status: 403 }
    );
  }

  if (invitation.expiresAt && invitation.expiresAt < new Date()) {
    await prisma.splitGroupInvitation.update({
      where: { id: invitation.id },
      data: { status: "EXPIRED" },
    });
    return NextResponse.json(
      { success: false, error: "Convite expirado" },
      { status: 410 }
    );
  }

  if (invitation.status !== "PENDING") {
    return NextResponse.json(
      { success: false, error: "Convite já processado" },
      { status: 409 }
    );
  }

  const result = await prisma.$transaction(async tx => {
    const updatedInvite = await tx.splitGroupInvitation.update({
      where: { id: invitation.id },
      data: { status: "ACCEPTED" },
    });

    const member = await tx.splitGroupMember.upsert({
      where: {
        groupId_userId: {
          groupId: invitation.groupId,
          userId: user.id,
        },
      },
      create: {
        groupId: invitation.groupId,
        userId: user.id,
        role: "MEMBER",
        status: "ACTIVE",
        joinedAt: new Date(),
      },
      update: {
        role: "MEMBER",
        status: "ACTIVE",
        leftAt: null,
        joinedAt: new Date(),
      },
    });

    return { updatedInvite, member };
  });

  return NextResponse.json({ success: true, data: result });
}
