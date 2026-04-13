import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import {
  inviteMemberSchema,
  removeMemberSchema,
} from "@/lib/validations/transaction-splits";
import { randomBytes } from "crypto";

export const dynamic = "force-dynamic";

const MAX_PENDING_INVITATIONS_PER_GROUP = 100;
const NEXT_OWNER_UNAVAILABLE_ERROR = "NEXT_OWNER_UNAVAILABLE";

type RouteContext = { params: { groupId: string } };

async function getMembership(userId: string, groupId: string) {
  return prisma.splitGroupMember.findFirst({
    where: { userId, groupId, status: "ACTIVE" },
    select: { role: true },
  });
}

export async function GET(request: Request, { params }: RouteContext) {
  const authResult = await requireUser({ request });
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;
  const { groupId } = params;

  const membership = await getMembership(user.id, groupId);
  if (!membership) {
    return NextResponse.json(
      { success: false, error: "Sem permissão" },
      { status: 403 }
    );
  }

  const group = await prisma.splitGroup.findFirst({
    where: { id: groupId, deletedAt: null },
    select: {
      id: true,
      members: {
        include: {
          user: {
            select: { id: true, name: true, email: true, imageUrl: true },
          },
        },
      },
      invitations: {
        where: { status: "PENDING" },
        select: {
          id: true,
          email: true,
          status: true,
          createdAt: true,
          expiresAt: true,
        },
      },
    },
  });

  if (!group) {
    return NextResponse.json(
      { success: false, error: "Grupo não encontrado" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    success: true,
    data: {
      members: group.members,
      invitations: group.invitations,
    },
  });
}

export async function POST(request: Request, { params }: RouteContext) {
  const authResult = await requireUser({ request });
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;
  const { groupId } = params;

  const membership = await getMembership(user.id, groupId);
  if (!membership || membership.role !== "OWNER") {
    return NextResponse.json(
      { success: false, error: "Sem permissão" },
      { status: 403 }
    );
  }

  const body = await request.json();
  const parsed = inviteMemberSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.errors[0]?.message },
      { status: 400 }
    );
  }

  const { email } = parsed.data;

  const group = await prisma.splitGroup.findFirst({
    where: { id: groupId, deletedAt: null },
    select: { id: true },
  });

  if (!group) {
    return NextResponse.json(
      { success: false, error: "Grupo não encontrado" },
      { status: 404 }
    );
  }

  const existingInvite = await prisma.splitGroupInvitation.findFirst({
    where: {
      groupId,
      email: { equals: email, mode: "insensitive" },
      status: "PENDING",
    },
  });

  if (existingInvite) {
    // Don't return token for existing invites (security: prevent token exposure)
    const { token, ...inviteWithoutToken } = existingInvite;
    void token;
    return NextResponse.json({ success: true, data: inviteWithoutToken });
  }

  const pendingInviteCount = await prisma.splitGroupInvitation.count({
    where: { groupId, status: "PENDING" },
  });

  if (pendingInviteCount >= MAX_PENDING_INVITATIONS_PER_GROUP) {
    return NextResponse.json(
      {
        success: false,
        error: "Limite de convites pendentes atingido para esse grupo",
      },
      { status: 429 }
    );
  }

  const invitedUser = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true },
  });

  if (invitedUser) {
    const activeMember = await prisma.splitGroupMember.findFirst({
      where: { groupId, userId: invitedUser.id, status: "ACTIVE" },
      select: { id: true },
    });

    if (activeMember) {
      return NextResponse.json(
        { success: false, error: "Usuário já faz parte do grupo" },
        { status: 409 }
      );
    }
  }

  // Set expiration to 7 days from now
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 7);

  const invitation = await prisma.$transaction(async tx => {
    const createdInvite = await tx.splitGroupInvitation.create({
      data: {
        groupId,
        email,
        token: randomBytes(32).toString("base64url"),
        invitedByUserId: user.id,
        expiresAt,
      },
    });

    if (invitedUser) {
      await tx.splitGroupMember.upsert({
        where: {
          groupId_userId: {
            groupId,
            userId: invitedUser.id,
          },
        },
        create: {
          groupId,
          userId: invitedUser.id,
          role: "MEMBER",
          status: "INVITED",
        },
        update: {
          role: "MEMBER",
          status: "INVITED",
          leftAt: null,
        },
      });
    }

    return createdInvite;
  });

  // Return token only once on creation with cache-control headers
  // Token is not returned in GET requests or for existing invitations
  return NextResponse.json(
    { success: true, data: invitation },
    {
      status: 201,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, private",
      },
    }
  );
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const authResult = await requireUser({ request });
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;
  const { groupId } = params;

  const membership = await getMembership(user.id, groupId);
  if (!membership) {
    return NextResponse.json(
      { success: false, error: "Sem permissão" },
      { status: 403 }
    );
  }

  const body = await request.json();
  const parsed = removeMemberSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.errors[0]?.message },
      { status: 400 }
    );
  }

  const { userId, nextOwnerUserId } = parsed.data;
  const isSelf = userId === user.id;

  if (!isSelf && membership.role !== "OWNER") {
    return NextResponse.json(
      { success: false, error: "Sem permissão" },
      { status: 403 }
    );
  }

  const targetMember = await prisma.splitGroupMember.findFirst({
    where: { groupId, userId, status: "ACTIVE" },
    select: { id: true, role: true },
  });

  if (!targetMember) {
    return NextResponse.json(
      { success: false, error: "Membro não encontrado" },
      { status: 404 }
    );
  }

  if (isSelf && targetMember.role === "OWNER") {
    const otherActiveMemberCount = await prisma.splitGroupMember.count({
      where: {
        groupId,
        status: "ACTIVE",
        userId: { not: userId },
      },
    });

    // Allow the last owner to leave only when there are no active members
    // and no pending invitations that could reactivate the group without an owner.
    if (otherActiveMemberCount === 0) {
      const pendingInviteCount = await prisma.splitGroupInvitation.count({
        where: { groupId, status: "PENDING" },
      });

      if (pendingInviteCount > 0) {
        return NextResponse.json(
          {
            success: false,
            error: "Não é possível sair com convites pendentes",
          },
          { status: 400 }
        );
      }

      const updated = await prisma.splitGroupMember.update({
        where: { id: targetMember.id },
        data: { role: "MEMBER", status: "LEFT", leftAt: new Date() },
      });

      return NextResponse.json({ success: true, data: updated });
    }

    if (!nextOwnerUserId) {
      return NextResponse.json(
        {
          success: false,
          error: "Selecione um novo owner para sair do grupo",
        },
        { status: 400 }
      );
    }

    if (nextOwnerUserId === userId) {
      return NextResponse.json(
        { success: false, error: "Novo owner inválido" },
        { status: 400 }
      );
    }

    const selectedNextOwner = await prisma.splitGroupMember.findFirst({
      where: {
        groupId,
        status: "ACTIVE",
        userId: nextOwnerUserId,
      },
      select: { id: true, userId: true },
    });

    if (!selectedNextOwner) {
      return NextResponse.json(
        { success: false, error: "Novo owner inválido" },
        { status: 400 }
      );
    }

    let updatedMember;
    try {
      updatedMember = await prisma.$transaction(async tx => {
        const confirmedNextOwner = await tx.splitGroupMember.findFirst({
          where: {
            id: selectedNextOwner.id,
            groupId,
            status: "ACTIVE",
          },
          select: { id: true },
        });

        if (!confirmedNextOwner) {
          throw new Error(NEXT_OWNER_UNAVAILABLE_ERROR);
        }

        await tx.splitGroupMember.update({
          where: { id: confirmedNextOwner.id },
          data: { role: "OWNER" },
        });

        return tx.splitGroupMember.update({
          where: { id: targetMember.id },
          data: { role: "MEMBER", status: "LEFT", leftAt: new Date() },
        });
      });
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === NEXT_OWNER_UNAVAILABLE_ERROR
      ) {
        return NextResponse.json(
          { success: false, error: "Novo owner inválido" },
          { status: 400 }
        );
      }
      throw error;
    }

    return NextResponse.json({ success: true, data: updatedMember });
  }

  if (targetMember.role === "OWNER") {
    const ownerCount = await prisma.splitGroupMember.count({
      where: { groupId, role: "OWNER", status: "ACTIVE" },
    });

    if (ownerCount <= 1) {
      return NextResponse.json(
        { success: false, error: "O grupo precisa de um owner ativo" },
        { status: 400 }
      );
    }
  }

  const updated = await prisma.splitGroupMember.update({
    where: { id: targetMember.id },
    data:
      targetMember.role === "OWNER"
        ? { role: "MEMBER", status: "LEFT", leftAt: new Date() }
        : { status: "LEFT", leftAt: new Date() },
  });

  return NextResponse.json({ success: true, data: updated });
}
