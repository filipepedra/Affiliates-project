import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, resolveTargetUser } from "@/lib/admin/utils";
import { getSerializedCreditCardsForUser } from "@/lib/credit-cards";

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

  const creditCards = await getSerializedCreditCardsForUser(
    targetResult.user.id
  );

  return NextResponse.json({
    success: true,
    data: creditCards,
    count: creditCards.length,
  });
}
