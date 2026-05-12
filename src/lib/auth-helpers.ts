import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth, clerkClient, verifyToken } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { asRecord, TELLER_BRIDGE_CLAIM } from "@/lib/clerk-token-utils";
import { captureServerException } from "@/lib/telemetry/server-exception";

export type AuthChannel = "web_session" | "mobile_bearer";

type AuthFailureCode =
  | "missing_authorization_header"
  | "malformed_authorization_header"
  | "missing_server_config"
  | "token_verification_failed"
  | "token_expired"
  | "invalid_token_payload"
  | "missing_bridge_claim"
  | "missing_subject_claim"
  | "session_user_resolution_failed"
  | "auth_session_error"
  | "unknown_user"
  | "auth_resolver_exception";

type AuthFailure = {
  channel: AuthChannel | "unknown";
  failureCode: AuthFailureCode;
  status: number;
};

type ResolvedAuthIdentity =
  | {
      ok: true;
      channel: AuthChannel;
      clerkUserId: string;
    }
  | {
      ok: false;
      failure: AuthFailure;
    };

type AuthenticatedUser = {
  id: string;
  clerkId: string;
  email: string | null;
  name: string | null;
  cpf: string | null;
  monthStartDay: number | null;
};

type RequireUserSuccess = {
  user: AuthenticatedUser;
  channel: AuthChannel;
};

type RequireUserFailure = {
  error: NextResponse;
};

export type RequireUserResult = RequireUserSuccess | RequireUserFailure;

type RequireUserOptions = {
  request?: Request;
  routeGroup?: string;
};

type JsonAuthErrorResponseOptions = {
  unauthorizedMessage: string;
  userNotFoundMessage?: string;
  serverErrorMessage?: string;
  includeSuccessFlag?: boolean;
};

const SENTRY_CAPTURE_FAILURE_CODES = new Set<AuthFailureCode>([
  "missing_server_config",
  "unknown_user",
  "auth_resolver_exception",
]);
const SAFE_ROUTE_GROUP_PATTERN = /^[a-z0-9_-]{1,64}$/;

function sanitizeRouteGroupCandidate(candidate: string | undefined) {
  const normalized = candidate?.trim();
  if (!normalized) {
    return "unknown";
  }

  return SAFE_ROUTE_GROUP_PATTERN.test(normalized) ? normalized : "unknown";
}

function resolveRouteGroup(
  request: Request | undefined,
  providedRouteGroup: string | undefined
): string {
  const providedCandidate = sanitizeRouteGroupCandidate(providedRouteGroup);
  if (providedCandidate !== "unknown") {
    return providedCandidate;
  }

  if (!request) {
    return "unknown";
  }

  try {
    const segments = new URL(request.url).pathname.split("/").filter(Boolean);
    return sanitizeRouteGroupCandidate(
      segments.length >= 2 ? segments[1] : undefined
    );
  } catch {
    return "unknown";
  }
}

function captureAuthFailure(
  failure: AuthFailure,
  routeGroup: string,
  originalError?: unknown
) {
  if (
    !originalError &&
    !SENTRY_CAPTURE_FAILURE_CODES.has(failure.failureCode)
  ) {
    return;
  }

  const error =
    originalError instanceof Error
      ? originalError
      : new Error(`auth_failure:${failure.failureCode}`);

  void captureServerException(error, {
    source: "api-route",
    feature: "auth",
    route: routeGroup,
    functionName: "requireUser",
    sentry: {
      level: originalError ? "error" : "warning",
      tags: {
        "auth.channel": failure.channel,
        "auth.failure_code": failure.failureCode,
        "api.route_group": routeGroup,
      },
    },
  });
}

function logAuthDecision(
  level: "info" | "warn",
  message: string,
  metadata: {
    routeGroup: string;
    channel: AuthChannel | "unknown";
    failureCode?: AuthFailureCode;
  }
) {
  if (level === "warn") {
    console.warn("[AUTH]", message, metadata);
    return;
  }

  console.info("[AUTH]", message, metadata);
}

function getAuthorizationHeader(request?: Request): string | null {
  if (request) {
    return request.headers.get("authorization");
  }

  try {
    return headers().get("authorization");
  } catch {
    return null;
  }
}

function parseBearerToken(authHeader: string | null):
  | {
      ok: true;
      token: string;
    }
  | {
      ok: false;
      failure: AuthFailure;
    } {
  if (!authHeader) {
    return {
      ok: false,
      failure: {
        channel: "mobile_bearer",
        failureCode: "missing_authorization_header",
        status: 401,
      },
    };
  }

  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return {
      ok: false,
      failure: {
        channel: "mobile_bearer",
        failureCode: "malformed_authorization_header",
        status: 401,
      },
    };
  }

  const token = match[1]?.trim() ?? "";
  if (!token) {
    return {
      ok: false,
      failure: {
        channel: "mobile_bearer",
        failureCode: "malformed_authorization_header",
        status: 401,
      },
    };
  }

  return {
    ok: true,
    token,
  };
}

function getStringClaim(payload: Record<string, unknown>, claim: string) {
  const value = payload[claim];
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

function extractVerificationPayload(verification: unknown):
  | {
      payload: Record<string, unknown>;
    }
  | {
      failureCode: AuthFailureCode;
    } {
  const verificationRecord = asRecord(verification);
  if (!verificationRecord) {
    return { failureCode: "invalid_token_payload" };
  }

  const errors = Array.isArray(verificationRecord.errors)
    ? verificationRecord.errors
    : [];

  if (errors.length > 0) {
    const hasExpiredError = errors.some(entry => {
      const errorRecord = asRecord(entry);
      if (!errorRecord) {
        return false;
      }

      const code =
        typeof errorRecord.code === "string"
          ? errorRecord.code.toLowerCase()
          : "";
      const message =
        typeof errorRecord.message === "string"
          ? errorRecord.message.toLowerCase()
          : "";

      return code.includes("expired") || message.includes("expired");
    });

    return {
      failureCode: hasExpiredError
        ? "token_expired"
        : "token_verification_failed",
    };
  }

  const payloadCandidate =
    "data" in verificationRecord
      ? asRecord(verificationRecord.data)
      : verificationRecord;

  if (!payloadCandidate) {
    return { failureCode: "invalid_token_payload" };
  }

  return { payload: payloadCandidate };
}

function buildAuthErrorResponse(status: number): NextResponse {
  if (status >= 500) {
    return new NextResponse("Erro de configuração de autenticação", { status });
  }

  return new NextResponse("Não autorizado", { status });
}

export function buildJsonAuthErrorResponse(
  errorResponse: NextResponse,
  options: JsonAuthErrorResponseOptions
) {
  const status =
    errorResponse.status >= 500
      ? 500
      : errorResponse.status === 404
        ? 404
        : errorResponse.status === 403
          ? 403
          : 401;

  const message =
    status === 500
      ? (options.serverErrorMessage ?? options.unauthorizedMessage)
      : status === 404
        ? (options.userNotFoundMessage ?? options.unauthorizedMessage)
        : options.unauthorizedMessage;

  if (options.includeSuccessFlag) {
    return NextResponse.json({ success: false, error: message }, { status });
  }

  return NextResponse.json({ error: message }, { status });
}

async function resolveUserIdFromSession(
  sessionId: string
): Promise<string | null> {
  try {
    const clerk = await clerkClient();
    const session = await clerk.sessions.getSession(sessionId);
    const sessionUserId =
      typeof session.userId === "string" ? session.userId : null;

    return sessionUserId && sessionUserId.startsWith("user_")
      ? sessionUserId
      : null;
  } catch {
    return null;
  }
}

async function resolveMobileBearerIdentity(
  request: Request | undefined
): Promise<ResolvedAuthIdentity> {
  const parsedToken = parseBearerToken(getAuthorizationHeader(request));
  if (!parsedToken.ok) {
    return {
      ok: false,
      failure: parsedToken.failure,
    };
  }

  const secretKey = process.env.CLERK_SECRET_KEY?.trim();
  if (!secretKey) {
    return {
      ok: false,
      failure: {
        channel: "mobile_bearer",
        failureCode: "missing_server_config",
        status: 500,
      },
    };
  }

  let verification: unknown;
  try {
    verification = await verifyToken(parsedToken.token, { secretKey });
  } catch {
    return {
      ok: false,
      failure: {
        channel: "mobile_bearer",
        failureCode: "token_verification_failed",
        status: 401,
      },
    };
  }

  const extracted = extractVerificationPayload(verification);
  if (!("payload" in extracted)) {
    return {
      ok: false,
      failure: {
        channel: "mobile_bearer",
        failureCode: extracted.failureCode,
        status: 401,
      },
    };
  }

  const payload = extracted.payload;
  const hasBridgeClaim = payload[TELLER_BRIDGE_CLAIM] === true;
  const subjectClaim = getStringClaim(payload, "sub");
  const sessionIdClaim = getStringClaim(payload, "sid");
  if (!hasBridgeClaim) {
    return {
      ok: false,
      failure: {
        channel: "mobile_bearer",
        failureCode: "missing_bridge_claim",
        status: 403,
      },
    };
  }

  let clerkUserId =
    subjectClaim && subjectClaim.startsWith("user_") ? subjectClaim : null;

  if (!clerkUserId && sessionIdClaim) {
    clerkUserId = await resolveUserIdFromSession(sessionIdClaim);
    if (!clerkUserId) {
      return {
        ok: false,
        failure: {
          channel: "mobile_bearer",
          failureCode: "session_user_resolution_failed",
          status: 403,
        },
      };
    }
  }

  if (!clerkUserId) {
    return {
      ok: false,
      failure: {
        channel: "mobile_bearer",
        failureCode: "missing_subject_claim",
        status: 403,
      },
    };
  }

  return {
    ok: true,
    channel: "mobile_bearer",
    clerkUserId,
  };
}

async function resolveAuthIdentity(
  request: Request | undefined
): Promise<ResolvedAuthIdentity> {
  try {
    const session = await auth();
    if (session?.userId) {
      return {
        ok: true,
        channel: "web_session",
        clerkUserId: session.userId,
      };
    }
  } catch {
    return {
      ok: false,
      failure: {
        channel: "web_session",
        failureCode: "auth_session_error",
        status: 401,
      },
    };
  }

  return resolveMobileBearerIdentity(request);
}

export async function requireUser(
  options: RequireUserOptions = {}
): Promise<RequireUserResult> {
  const routeGroup = resolveRouteGroup(options.request, options.routeGroup);

  try {
    const identity = await resolveAuthIdentity(options.request);

    if (!identity.ok) {
      captureAuthFailure(identity.failure, routeGroup);
      logAuthDecision("warn", "Authentication rejected", {
        routeGroup,
        channel: identity.failure.channel,
        failureCode: identity.failure.failureCode,
      });

      return {
        error: buildAuthErrorResponse(identity.failure.status),
      };
    }

    logAuthDecision("info", "Authentication resolved", {
      routeGroup,
      channel: identity.channel,
    });

    const user = await prisma.user.findUnique({
      where: { clerkId: identity.clerkUserId },
      select: {
        id: true,
        clerkId: true,
        email: true,
        name: true,
        cpf: true,
        monthStartDay: true,
      },
    });

    if (!user) {
      const failure: AuthFailure = {
        channel: identity.channel,
        failureCode: "unknown_user",
        status: 401,
      };
      captureAuthFailure(failure, routeGroup);
      logAuthDecision("warn", "Authenticated identity has no local user", {
        routeGroup,
        channel: identity.channel,
        failureCode: "unknown_user",
      });

      return {
        error: NextResponse.json(
          { error: "unknown_user" },
          { status: 401 }
        ),
      };
    }

    return {
      user,
      channel: identity.channel,
    };
  } catch (error) {
    const failure: AuthFailure = {
      channel: "unknown",
      failureCode: "auth_resolver_exception",
      status: 401,
    };

    captureAuthFailure(failure, routeGroup, error);
    logAuthDecision("warn", "Authentication resolver failed unexpectedly", {
      routeGroup,
      channel: "unknown",
      failureCode: "auth_resolver_exception",
    });

    return {
      error: new NextResponse("Erro de autenticação", { status: 401 }),
    };
  }
}
