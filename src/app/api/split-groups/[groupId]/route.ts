import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { updateGroupSchema } from "@/lib/validations/transaction-splits";

export const dynamic = "force-dynamic";

type RouteContext = { params: { groupId: string } };

async function requireActiveMembership(userId: string, groupId: string) {
  const membership = await prisma.splitGroupMember.findFirst({
    where: { userId, groupId, status: "ACTIVE" },
    select: { role: true },
  });

  return membership;
}

export async function GET(request: Request, { params }: RouteContext) {
  const authResult = await requireUser({ request });
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;
  const { groupId } = params;

  const membership = await requireActiveMembership(user.id, groupId);
  if (!membership) {
    return NextResponse.json(
      { success: false, error: "Grupo não encontrado" },
      { status: 404 }
    );
  }

  const group = await prisma.splitGroup.findFirst({
    where: { id: groupId, deletedAt: null },
    include: {
      members: {
        include: {
          user: {
            select: { id: true, name: true, email: true, imageUrl: true },
          },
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

  return NextResponse.json({ success: true, data: group });
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const authResult = await requireUser({ request });
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;
  const { groupId } = params;

  const membership = await requireActiveMembership(user.id, groupId);
  if (!membership || membership.role !== "OWNER") {
    return NextResponse.json(
      { success: false, error: "Sem permissão" },
      { status: 403 }
    );
  }

  const body = await request.json();
  const parsed = updateGroupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.errors[0]?.message },
      { status: 400 }
    );
  }

  const group = await prisma.splitGroup.update({
    where: { id: groupId },
    data: parsed.data,
  });

  return NextResponse.json({ success: true, data: group });
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const authResult = await requireUser({ request });
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;
  const { groupId } = params;

  const membership = await requireActiveMembership(user.id, groupId);
  if (!membership || membership.role !== "OWNER") {
    return NextResponse.json(
      { success: false, error: "Sem permissão" },
      { status: 403 }
    );
  }

  const group = await prisma.splitGroup.update({
    where: { id: groupId },
    data: { deletedAt: new Date() },
  });

  return NextResponse.json({ success: true, data: group });
}
