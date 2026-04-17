import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireAdmin } from "@/lib/admin/utils";
import { prisma } from "@/lib/prisma";
import { serializeAdminUser } from "@/lib/serializers";

export const dynamic = "force-dynamic";

const adminUserSelect = {
  id: true,
  email: true,
  name: true,
  monthStartDay: true,
} satisfies Prisma.UserSelect;

export async function GET(request: NextRequest) {
  const adminResult = await requireAdmin();
  if ("error" in adminResult) {
    return adminResult.error;
  }

  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search")?.trim();
  const limitParam = searchParams.get("limit");
  const limit = Math.min(parseInt(limitParam || "50", 10) || 50, 200);

  const targetUserId = searchParams.get("userId");
  const targetEmail = searchParams.get("email");

  if (targetUserId || targetEmail) {
    const user = await prisma.user.findFirst({
      select: adminUserSelect,
      where: {
        OR: [
          ...(targetUserId ? [{ id: targetUserId }] : []),
          ...(targetEmail
            ? [
                {
                  email: {
                    equals: targetEmail,
                    mode: Prisma.QueryMode.insensitive,
                  },
                },
              ]
            : []),
        ],
      },
    });

    if (!user) {
      return NextResponse.json({
        success: true,
        data: [],
        count: 0,
      });
    }

    return NextResponse.json({
      success: true,
      data: [serializeAdminUser(user)],
      count: 1,
    });
  }

  const users = await prisma.user.findMany({
    select: adminUserSelect,
    where: search
      ? {
          OR: [
            { email: { contains: search, mode: Prisma.QueryMode.insensitive } },
            { name: { contains: search, mode: Prisma.QueryMode.insensitive } },
          ],
        }
      : undefined,
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  return NextResponse.json({
    success: true,
    data: users.map(serializeAdminUser),
    count: users.length,
  });
}
