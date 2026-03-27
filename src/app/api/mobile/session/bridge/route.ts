import { clerkClient, verifyToken } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const BRIDGE_CLAIM = "teller_bridge";
const TOKEN_TTL_SECONDS = 300;

function buildOrigin(request: Request) {
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const forwardedHost =
    request.headers.get("x-forwarded-host") || request.headers.get("host");

  if (forwardedHost) {
    return `${forwardedProto ?? "https"}://${forwardedHost}`;
  }

  return new URL(request.url).origin;
}

export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get("authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();

    if (!token) {
      return NextResponse.json(
        { error: "missing_token" },
        {
          status: 401,
        }
      );
    }

    const secretKey = process.env.CLERK_SECRET_KEY;
    if (!secretKey) {
      console.error("[MOBILE_BRIDGE] Missing CLERK_SECRET_KEY");
      return NextResponse.json(
        { error: "missing_server_config" },
        {
          status: 500,
        }
      );
    }

    const verification = await verifyToken(token, { secretKey });

    if ("errors" in verification) {
      console.error("[MOBILE_BRIDGE] Token verification failed", {
        reason: verification.errors[0]?.message,
      });
      return NextResponse.json(
        { error: "invalid_token" },
        {
          status: 401,
        }
      );
    }

    const payload = verification.data;
    const bridgeAllowed = Boolean((payload as Record<string, unknown>)[BRIDGE_CLAIM]);

    if (!bridgeAllowed) {
      return NextResponse.json(
        { error: "missing_bridge_claim" },
        {
          status: 403,
        }
      );
    }

    const userId = payload.sub;
    if (!userId) {
      return NextResponse.json(
        { error: "missing_user" },
        {
          status: 400,
        }
      );
    }

    const signInToken = await clerkClient.signInTokens.createSignInToken({
      userId,
      expiresInSeconds: TOKEN_TTL_SECONDS,
    });

    const origin = buildOrigin(request);
    const bridgeUrl = `${origin}/mobile-bridge?ticket=${encodeURIComponent(
      signInToken.token
    )}`;

    return NextResponse.json({
      ticket: signInToken.token,
      bridgeUrl,
    });
  } catch (error) {
    console.error("[MOBILE_BRIDGE] Unexpected error", error);
    return NextResponse.json(
      { error: "internal_error" },
      {
        status: 500,
      }
    );
  }
}
