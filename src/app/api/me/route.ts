import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth-helpers";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authResult = await requireUser({ request, routeGroup: "me" });

  if ("error" in authResult) {
    return authResult.error;
  }

  return NextResponse.json({
    user: {
      id: authResult.user.id,
      clerkId: authResult.user.clerkId,
      email: authResult.user.email,
    },
  });
}
