import { clerkClient, verifyToken } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { asRecord, TELLER_BRIDGE_CLAIM } from "@/lib/clerk-token-utils";
import { signBridgeHandshake } from "@/lib/mobile-bridge-signing";

export const dynamic = "force-dynamic";

const TOKEN_TTL_SECONDS = 300;
const MOBILE_WEBAPP_ORIGIN_HEADER = "x-mobile-webapp-origin";

type BridgeErrorCode =
  | "missing_token"
  | "missing_server_config"
  | "invalid_token"
  | "auth_denied"
  | "missing_bridge_claim"
  | "internal_error";

type AuthMode = "bearer_token";

function parseOriginCandidate(value: string | null | undefined): string | null {
  const candidate = value?.trim() ?? "";
  if (!candidate) {
    return null;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const hostname = parsed.hostname.toLowerCase();
    if (
      hostname === "0.0.0.0" ||
      hostname === "127.0.0.1" ||
      hostname === "[::1]" ||
      hostname === "localhost"
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function resolveTrustedOriginFromEnv(): string | null {
  const configuredBaseUrl =
    process.env.APP_BASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    "";
  const parsedOrigin = parseOriginCandidate(configuredBaseUrl);

  if (configuredBaseUrl && !parsedOrigin) {
    console.error("[MOBILE_BRIDGE] Invalid APP_BASE_URL/NEXT_PUBLIC_APP_URL");
  }

  return parsedOrigin;
}

function resolveOriginFromHostHeaders(request: Request): string | null {
  const forwardedProtoRaw = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  const forwardedProto =
    forwardedProtoRaw === "https" || forwardedProtoRaw === "http"
      ? forwardedProtoRaw
      : "http";

  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host = request.headers.get("host")?.split(",")[0]?.trim();

  if (forwardedHost) {
    return parseOriginCandidate(`${forwardedProto}://${forwardedHost}`);
  }

  if (host) {
    return parseOriginCandidate(`${forwardedProto}://${host}`);
  }

  return null;
}

function buildOrigin(request: Request): string {
  const trustedOrigin = resolveTrustedOriginFromEnv();
  if (trustedOrigin) {
    return trustedOrigin;
  }

  const mobileWebAppOrigin = parseOriginCandidate(
    request.headers.get(MOBILE_WEBAPP_ORIGIN_HEADER)
  );
  if (mobileWebAppOrigin) {
    return mobileWebAppOrigin;
  }

  const requestOrigin = parseOriginCandidate(new URL(request.url).origin);
  if (requestOrigin) {
    return requestOrigin;
  }

  const hostHeaderOrigin = resolveOriginFromHostHeaders(request);
  if (hostHeaderOrigin) {
    return hostHeaderOrigin;
  }

  return "http://localhost";
}

function errorResponse(code: BridgeErrorCode, status: number) {
  return NextResponse.json(
    { error: code },
    {
      status,
    }
  );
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
    const clerk = await clerkClient();
    const authHeader = request.headers.get("authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    const handshakeId = sanitizeHandshakeId(
      request.headers.get("x-handshake-id")
    );
    const authMode: AuthMode = "bearer_token";

    if (!token) {
      return errorResponse("missing_token", 401);
    }

    const secretKey = process.env.CLERK_SECRET_KEY;
    if (!secretKey) {
      console.error("[MOBILE_BRIDGE] Missing CLERK_SECRET_KEY");
      return errorResponse("missing_server_config", 500);
    }

    let userId: string | null = null;

    if (token) {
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
        console.error(
          "[MOBILE_BRIDGE] Token verification returned no payload",
          {
            authMode,
            handshakeId: handshakeId ?? "none",
          }
        );
        return errorResponse("invalid_token", 401);
      }

      const bridgeAllowed = payloadRecord[TELLER_BRIDGE_CLAIM] === true;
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
          const session = await clerk.sessions.getSession(sessionId);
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
      signInToken = await clerk.signInTokens.createSignInToken({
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
    bridgeUrl.searchParams.set("expectedClerkId", userId);
    const bridgeSig = signBridgeHandshake(handshakeId ?? "", userId);
    bridgeUrl.searchParams.set("bridgeSig", bridgeSig);
    if (handshakeId) {
      bridgeUrl.searchParams.set("handshakeId", handshakeId);
    }

    return NextResponse.json(
      {
        bridgeUrl: bridgeUrl.toString(),
        handshakeId,
        expectedClerkId: userId,
      },
      { headers: { "Referrer-Policy": "no-referrer" } }
    );
  } catch (error) {
    console.error("[MOBILE_BRIDGE] Unexpected error", error);
    return errorResponse("internal_error", 500);
  }
}
