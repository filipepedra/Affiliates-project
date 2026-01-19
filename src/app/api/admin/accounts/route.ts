import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { serializeAccount } from "@/lib/serializers";
import { requireAdmin, resolveTargetUser } from "@/lib/admin/utils";

export const dynamic = "force-dynamic";




export async function GET(request: NextRequest) {
  const adminResult = await requireAdmin();
  if ("error" in adminResult) {
    return adminResult.error;
  }

  const { searchParams } = new URL(request.url);
  const targetResult = await resolveTargetUser(searchParams);
  if ("error" in targetResult) {
    return targetResult.error;
  }

  const accounts = await prisma.account.findMany({
    where: { userId: targetResult.user.id },
    include: {
      consent: {
        select: {
          organizationLogo: true,
          organizationName: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({
    success: true,
    data: accounts.map(serializeAccount),
    count: accounts.length,
  });
}
