import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth-helpers";
import { isMeRateLimited } from "./rate-limit-state";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authResult = await requireUser({ request, routeGroup: "me" });

  if ("error" in authResult) {
    return authResult.error;
  }

  const clerkId = authResult.user.clerkId;
  if (!clerkId) {
    return NextResponse.json({ error: "identity_missing" }, { status: 500 });
  }

  if (isMeRateLimited(clerkId)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  return NextResponse.json({
    user: {
      clerkId,
    },
  });
}
