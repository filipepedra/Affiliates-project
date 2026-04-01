import { clerkClient, verifyToken } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const BRIDGE_CLAIM = "teller_bridge";
const TOKEN_TTL_SECONDS = 300;

type BridgeErrorCode =
  | "missing_token"
  | "missing_server_config"
  | "invalid_token"
  | "auth_denied"
  | "missing_bridge_claim"
  | "internal_error";

type AuthMode = "session_header" | "bearer_token";

function buildOrigin(request: Request) {
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const forwardedHost =
    request.headers.get("x-forwarded-host") || request.headers.get("host");
  const requestProtocol = new URL(request.url).protocol.replace(":", "");

  if (forwardedHost) {
    return `${forwardedProto ?? requestProtocol}://${forwardedHost}`;
  }

  return new URL(request.url).origin;
}

function errorResponse(code: BridgeErrorCode, status: number) {
  return NextResponse.json(
    { error: code },
    {
      status,
    }
  );
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  return value as Record<string, unknown>;
}

function extractPayloadFromVerification(verification: unknown) {
  const verificationRecord = asRecord(verification);
  if (!verificationRecord) {
    return null;
  }

  const errorsValue = verificationRecord.errors;
  if (Array.isArray(errorsValue) && errorsValue.length > 0) {
    return null;
  }

  if ("data" in verificationRecord) {
    return asRecord(verificationRecord.data);
  }

  return verificationRecord;
}

function sanitizeHandshakeId(value: string | null): string | null {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(trimmed)) {
    return null;
  }

  return trimmed;
}

function isResourceNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const status =
    "status" in error &&
    typeof (error as { status?: unknown }).status === "number"
      ? (error as { status: number }).status
      : null;
  if (status === 404) {
    return true;
  }

  const clerkErrors =
    "errors" in error && Array.isArray((error as { errors?: unknown[] }).errors)
      ? ((error as { errors: unknown[] }).errors as Array<{
          code?: unknown;
          message?: unknown;
        }>)
      : [];

  return clerkErrors.some(entry => {
    const code = typeof entry.code === "string" ? entry.code : "";
    const message = typeof entry.message === "string" ? entry.message : "";
    return code === "resource_not_found" || /not found/i.test(message);
  });
}

export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get("authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    const sessionIdHeader = request.headers.get("x-mobile-session-id")?.trim();
    const sessionIdFromHeader =
      sessionIdHeader && sessionIdHeader.length > 0 ? sessionIdHeader : null;
    const handshakeId = sanitizeHandshakeId(
      request.headers.get("x-handshake-id")
    );
    const authMode: AuthMode = sessionIdFromHeader
      ? "session_header"
      : "bearer_token";

    if (!token && !sessionIdFromHeader) {
      return errorResponse("missing_token", 401);
    }

    const secretKey = process.env.CLERK_SECRET_KEY;
    if (!secretKey) {
      console.error("[MOBILE_BRIDGE] Missing CLERK_SECRET_KEY");
      return errorResponse("missing_server_config", 500);
    }

    let userId: string | null = null;

    if (sessionIdFromHeader) {
      try {
        const session =
          await clerkClient.sessions.getSession(sessionIdFromHeader);
        const status =
          typeof session.status === "string" ? session.status : "unknown";
        if (status !== "active") {
          return errorResponse("auth_denied", 403);
        }
        userId =
          typeof session.userId === "string" ? String(session.userId) : null;
      } catch (error) {
        console.error("[MOBILE_BRIDGE] Session header validation failed", {
          reason: error instanceof Error ? error.message : "unknown_error",
          authMode,
          handshakeId: handshakeId ?? "none",
        });
        if (isResourceNotFoundError(error)) {
          return errorResponse("auth_denied", 403);
        }
        return errorResponse("internal_error", 500);
      }
    } else if (token) {
      let verification: unknown;
      try {
        verification = await verifyToken(token, { secretKey });
      } catch (error) {
        console.error("[MOBILE_BRIDGE] Token verification threw", {
          reason: error instanceof Error ? error.message : "unknown_error",
          authMode,
          handshakeId: handshakeId ?? "none",
        });
        return errorResponse("invalid_token", 401);
      }

      const payloadRecord = extractPayloadFromVerification(verification);
      if (!payloadRecord) {
        console.error("[MOBILE_BRIDGE] Token verification returned no payload", {
          authMode,
          handshakeId: handshakeId ?? "none",
        });
        return errorResponse("invalid_token", 401);
      }

      const bridgeAllowed = Boolean(payloadRecord[BRIDGE_CLAIM]);
      const hasSessionShape =
        typeof payloadRecord.sub === "string" &&
        typeof payloadRecord.sid === "string";

      if (!bridgeAllowed && !hasSessionShape) {
        return errorResponse("missing_bridge_claim", 403);
      }

      const sessionId =
        typeof payloadRecord.sid === "string"
          ? String(payloadRecord.sid)
          : null;

      userId =
        typeof payloadRecord.sub === "string"
          ? String(payloadRecord.sub)
          : null;

      if ((!userId || !userId.startsWith("user_")) && sessionId) {
        try {
          const session = await clerkClient.sessions.getSession(sessionId);
          userId =
            typeof session.userId === "string" ? String(session.userId) : null;
        } catch (error) {
          console.error("[MOBILE_BRIDGE] Failed to resolve session user", {
            reason: error instanceof Error ? error.message : "unknown_error",
            authMode,
            handshakeId: handshakeId ?? "none",
          });
        }
      }
    }

    if (!userId || !userId.startsWith("user_")) {
      return errorResponse("auth_denied", 403);
    }

    let signInToken: { token: string };
    try {
      signInToken = await clerkClient.signInTokens.createSignInToken({
        userId,
        expiresInSeconds: TOKEN_TTL_SECONDS,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "unknown_error";
      console.error("[MOBILE_BRIDGE] Failed to create sign-in token", {
        reason,
        authMode,
        handshakeId: handshakeId ?? "none",
      });

      if (isResourceNotFoundError(error)) {
        return errorResponse("auth_denied", 403);
      }

      const lowerReason = reason.toLowerCase();
      if (
        lowerReason.includes("user") &&
        (lowerReason.includes("not found") || lowerReason.includes("invalid"))
      ) {
        return errorResponse("auth_denied", 403);
      }

      return errorResponse("internal_error", 500);
    }

    const origin = buildOrigin(request);
    const bridgeUrl = new URL("/mobile-bridge", origin);
    bridgeUrl.searchParams.set("ticket", signInToken.token);
    if (handshakeId) {
      bridgeUrl.searchParams.set("handshakeId", handshakeId);
    }

    return NextResponse.json({
      ticket: signInToken.token,
      bridgeUrl: bridgeUrl.toString(),
      handshakeId,
    });
  } catch (error) {
    console.error("[MOBILE_BRIDGE] Unexpected error", error);
    return errorResponse("internal_error", 500);
  }
}
