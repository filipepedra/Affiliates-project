import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { createGroupSchema } from "@/lib/validations/transaction-splits";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authResult = await requireUser({ request });
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;

  const groups = await prisma.splitGroup.findMany({
    where: {
      deletedAt: null,
      members: {
        some: {
          userId: user.id,
          status: "ACTIVE",
        },
      },
    },
    include: {
      members: {
        where: { status: "ACTIVE" },
        include: {
          user: {
            select: { id: true, name: true, email: true, imageUrl: true },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ success: true, data: groups });
}

export async function POST(request: Request) {
  const authResult = await requireUser({ request });
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;

  const body = await request.json();
  const parsed = createGroupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.errors[0]?.message },
      { status: 400 }
    );
  }

  const { name, icon } = parsed.data;

  const group = await prisma.$transaction(async tx => {
    const createdGroup = await tx.splitGroup.create({
      data: {
        name,
        icon,
        createdByUserId: user.id,
        members: {
          create: {
            userId: user.id,
            role: "OWNER",
            status: "ACTIVE",
            joinedAt: new Date(),
          },
        },
      },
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

    return createdGroup;
  });

  return NextResponse.json({ success: true, data: group }, { status: 201 });
}
