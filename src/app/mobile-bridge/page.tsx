"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useSearchParams, useRouter } from "next/navigation";
import { useAuth, useClerk, useSignIn } from "@clerk/nextjs";
import * as Sentry from "@sentry/nextjs";
import { AUTH_MARKETING_COPY } from "@/lib/auth-copy";
import { emitWebBridgeResult } from "@/lib/mobile-bridge-events";
import { hmacForTelemetry } from "@/lib/bridge-telemetry";

type BridgeReasonCode =
  | "ticket_missing"
  | "ticket_invalid"
  | "ticket_expired"
  | "ticket_incomplete"
  | "clerk_unavailable"
  | "identity_mismatch"
  | "retry_requested"
  | "reauth_requested"
  | "unknown";

type BridgeErrorState = {
  message: string;
  reasonCode: BridgeReasonCode;
};

type OAuthStrategy = "oauth_google" | "oauth_apple";

const CLERK_LOAD_TIMEOUT_MS = 8000;
const BRIDGE_SIGN_IN_TIMEOUT_MS = 15000;
const IDENTITY_CHECK_TIMEOUT_MS = 10000;
const HANDSHAKE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;
const CLERK_ID_PATTERN = /^user_[a-zA-Z0-9_-]{1,128}$/;
function sanitizeHandshakeId(value?: string): string | undefined {
  if (!value) {
    return undefined;
  }

  if (HANDSHAKE_ID_PATTERN.test(value)) {
    return value;
  }

  return undefined;
}

function sanitizeExpectedClerkId(value?: string | null): string | undefined {
  const candidate = value?.trim();
  if (!candidate) {
    return undefined;
  }

  return CLERK_ID_PATTERN.test(candidate) ? candidate : undefined;
}

function createLinkedAbortController(root: AbortSignal): AbortController {
  const ctrl = new AbortController();
  if (root.aborted) {
    ctrl.abort(root.reason);
  } else {
    root.addEventListener("abort", () => ctrl.abort(root.reason), {
      once: true,
      signal: ctrl.signal,
    });
  }
  return ctrl;
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(new Error(`${label}_timeout`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }
}

function redirectToHome(router: ReturnType<typeof useRouter>): void {
  window.setTimeout(() => {
    router.replace("/");
  }, 0);
}

function redirectToWelcome(router: ReturnType<typeof useRouter>): void {
  window.setTimeout(() => {
    router.replace("/welcome");
  }, 0);
}

async function verifyBridgeSig(
  handshakeId: string | undefined,
  expectedClerkId: string,
  bridgeSig: string | undefined,
  signal?: AbortSignal
): Promise<boolean> {
  if (!bridgeSig) {
    return false;
  }
  try {
    const response = await fetch("/api/mobile/session/bridge/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        handshakeId: handshakeId ?? "",
        expectedClerkId,
        bridgeSig,
      }),
      signal,
    });
    if (!response.ok) {
      return false;
    }
    const payload = (await response.json()) as { valid?: unknown };
    return payload.valid === true;
  } catch {
    return false;
  }
}

type CurrentIdentity = {
  clerkId: string;
};

async function fetchCurrentIdentity(
  signal?: AbortSignal
): Promise<CurrentIdentity> {
  const response = await fetch("/api/me", {
    method: "GET",
    cache: "no-store",
    credentials: "same-origin",
    headers: {
      Accept: "application/json",
    },
    signal,
  });

  if (!response.ok) {
    if (response.status === 401) {
      try {
        const body = (await response.json()) as { error?: unknown };
        if (typeof body.error === "string" && body.error === "unknown_user") {
          throw new Error("identity_check_unknown_user");
        }
      } catch (parseError) {
        if (
          parseError instanceof Error &&
          parseError.message === "identity_check_unknown_user"
        ) {
          throw parseError;
        }
        // body wasn't JSON — fall through to generic failure
      }
    }
    throw new Error(`identity_check_failed:${response.status}`);
  }

  const payload = (await response.json()) as {
    user?: {
      clerkId?: unknown;
    };
  };
  const clerkId =
    typeof payload.user?.clerkId === "string" ? payload.user.clerkId : "";
  if (!clerkId) {
    throw new Error("identity_check_missing_clerk_id");
  }

  return { clerkId };
}

function isUnknownUserError(error: unknown): boolean {
  return (
    error instanceof Error && error.message === "identity_check_unknown_user"
  );
}

async function captureIdentityMismatch(params: {
  handshakeId?: string;
  expectedClerkId?: string;
  resolvedClerkId?: string;
}): Promise<void> {
  const [expectedClerkIdHash, resolvedClerkIdHash] = await Promise.all([
    hmacForTelemetry(params.expectedClerkId),
    hmacForTelemetry(params.resolvedClerkId),
  ]);
  Sentry.withScope(scope => {
    scope.setTag("auth.channel", "mobile_bridge");
    scope.setTag("bridge.correlation_id", params.handshakeId ?? "none");
    scope.setTag("env", process.env.NEXT_PUBLIC_APP_ENV ?? "unknown");
    scope.setTag("route_group", "mobile-bridge");
    scope.setExtra("expectedClerkIdHash", expectedClerkIdHash);
    scope.setExtra("resolvedClerkIdHash", resolvedClerkIdHash);
    Sentry.captureMessage("mobile_auth_identity_mismatch", "error");
  });
}

function isAlreadySignedInError(error: unknown): boolean {
  const messageMatches = (value: unknown): boolean =>
    typeof value === "string" && /already\s+signed\s+in/i.test(value);

  if (error instanceof Error && messageMatches(error.message)) {
    return true;
  }

  if (
    error &&
    typeof error === "object" &&
    "errors" in error &&
    Array.isArray((error as { errors?: unknown[] }).errors)
  ) {
    const errors = (error as { errors: Array<Record<string, unknown>> }).errors;
    return errors.some(entry => {
      const code = typeof entry.code === "string" ? entry.code : "";
      if (
        code === "session_exists" ||
        code === "already_signed_in" ||
        code === "client_state_invalid"
      ) {
        return true;
      }
      return (
        messageMatches(entry.message) ||
        messageMatches(entry.longMessage) ||
        messageMatches(entry.long_message)
      );
    });
  }

  return false;
}

function emitNeedsSetupAndRedirect(params: {
  router: ReturnType<typeof useRouter>;
  handshakeId?: string;
  expectedClerkId?: string;
  resolvedClerkId?: string;
  logMessage: string;
}): void {
  console.info(params.logMessage, {
    handshakeId: params.handshakeId ?? "none",
  });
  emitWebBridgeResult({
    status: "success",
    reasonCode: "needs_setup",
    handshakeId: params.handshakeId,
    expectedClerkId: params.expectedClerkId,
    // useAuth().userId may not have re-rendered yet after a very recent
    // setActive(), so the caller's resolvedClerkId can arrive undefined.
    // Fall back to the expectedClerkId baked into the signed bridge URL —
    // both refer to the same Clerk user in the needs_setup branch. The
    // native side also bypasses compareBridgeIdentity for this reasonCode,
    // but this fallback keeps the contract well-formed for logs/Sentry.
    resolvedClerkId: params.resolvedClerkId ?? params.expectedClerkId,
  });
  redirectToWelcome(params.router);
}

type VerifyResolution =
  | { status: "resolved" }
  | { status: "failed"; reasonCode: BridgeReasonCode; error: unknown };

async function verifyAndResolveExistingSession(params: {
  handshakeId?: string;
  expectedClerkId?: string;
  userId?: string;
  router: ReturnType<typeof useRouter>;
  signOut: () => Promise<unknown>;
  failIdentityMismatch: (args: { resolvedClerkId?: string }) => void;
  needsSetupLogMessage: string;
  signal?: AbortSignal;
}): Promise<VerifyResolution> {
  try {
    const identity = await withTimeout(
      fetchCurrentIdentity(params.signal),
      IDENTITY_CHECK_TIMEOUT_MS,
      "identity_check"
    );
    if (params.expectedClerkId && identity.clerkId !== params.expectedClerkId) {
      await params.signOut();
      params.failIdentityMismatch({ resolvedClerkId: identity.clerkId });
      return { status: "resolved" };
    }
    emitWebBridgeResult({
      status: "success",
      handshakeId: params.handshakeId,
      expectedClerkId: params.expectedClerkId,
      resolvedClerkId: identity.clerkId,
    });
    redirectToHome(params.router);
    return { status: "resolved" };
  } catch (identityError) {
    if (isUnknownUserError(identityError)) {
      emitNeedsSetupAndRedirect({
        router: params.router,
        handshakeId: params.handshakeId,
        expectedClerkId: params.expectedClerkId,
        resolvedClerkId: params.userId,
        logMessage: params.needsSetupLogMessage,
      });
      return { status: "resolved" };
    }
    const reasonCode = resolveBridgeReasonCode(identityError);
    return { status: "failed", reasonCode, error: identityError };
  }
}

function resolveBridgeReasonCode(error: unknown): BridgeReasonCode {
  if (error instanceof Error) {
    const message = error.message.toLowerCase();

    if (message.includes("expired")) {
      return "ticket_expired";
    }

    if (
      message.includes("ticket") &&
      (message.includes("invalid") || message.includes("malformed"))
    ) {
      return "ticket_invalid";
    }

    if (
      message.startsWith("identity_check_failed:") ||
      message === "identity_check_missing_clerk_id"
    ) {
      return "clerk_unavailable";
    }

    if (message.includes("network") || message.includes("timeout")) {
      return "clerk_unavailable";
    }
  }

  if (
    error &&
    typeof error === "object" &&
    "errors" in error &&
    Array.isArray((error as { errors?: unknown[] }).errors)
  ) {
    const errors = (error as { errors: Array<{ code?: unknown }> }).errors;
    const hasExpiredCode = errors.some(
      entry => typeof entry.code === "string" && entry.code.includes("expired")
    );
    if (hasExpiredCode) {
      return "ticket_expired";
    }

    const hasInvalidCode = errors.some(
      entry => typeof entry.code === "string" && entry.code.includes("invalid")
    );
    if (hasInvalidCode) {
      return "ticket_invalid";
    }
  }

  return "unknown";
}

export default function MobileBridgePage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { isSignedIn, userId } = useAuth();
  const { signOut } = useClerk();
  const { signIn, isLoaded, setActive } = useSignIn();
  const [error, setError] = useState<BridgeErrorState | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const attemptedKeyRef = useRef<string | null>(null);
  const resolvedRef = useRef(false);
  const verifyInFlightRef = useRef(false);
  const sigVerifyInFlightRef = useRef(false);
  const ticket = searchParams.get("ticket");
  const handshakeParam = searchParams.get("handshakeId");
  const handshakeId = sanitizeHandshakeId(handshakeParam ?? undefined);
  const expectedClerkId = sanitizeExpectedClerkId(
    searchParams.get("expectedClerkId")
  );
  const bridgeSig = searchParams.get("bridgeSig") ?? undefined;

  const emitBridgeFailure = useCallback(
    (reasonCode: BridgeReasonCode) => {
      emitWebBridgeResult({
        status: "failed",
        reasonCode,
        handshakeId,
        expectedClerkId,
        resolvedClerkId: userId ?? undefined,
      });
    },
    [expectedClerkId, handshakeId, userId]
  );

  const failIdentityMismatch = useCallback(
    (params: { resolvedClerkId?: string }) => {
      console.warn("[MOBILE_BRIDGE_PAGE] Identity mismatch detected", {
        handshakeId: handshakeId ?? "none",
        identityMismatched: true,
      });
      void captureIdentityMismatch({
        handshakeId,
        expectedClerkId,
        resolvedClerkId: params.resolvedClerkId,
      });
      setError({
        message:
          "Não foi possível confirmar sua sessão. Toque em tentar novamente.",
        reasonCode: "identity_mismatch",
      });
      emitWebBridgeResult({
        status: "failed",
        reasonCode: "identity_mismatch",
        handshakeId,
        expectedClerkId,
        resolvedClerkId: params.resolvedClerkId,
      });
    },
    [expectedClerkId, handshakeId]
  );

  useEffect(() => {
    if (!ticket || error) {
      return;
    }

    if (isLoaded && signIn && typeof setActive === "function") {
      return;
    }

    const timeout = window.setTimeout(() => {
      console.error("[MOBILE_BRIDGE_PAGE] Clerk did not load in time", {
        handshakeId: handshakeId ?? "none",
      });
      setError({
        message: "Não foi possível autenticar. Tente novamente.",
        reasonCode: "clerk_unavailable",
      });
      emitWebBridgeResult({
        status: "failed",
        reasonCode: "clerk_unavailable",
        handshakeId,
      });
    }, CLERK_LOAD_TIMEOUT_MS);

    return () => {
      window.clearTimeout(timeout);
    };
  }, [error, handshakeId, isLoaded, setActive, signIn, ticket]);

  useEffect(() => {
    if (!ticket && isSignedIn) {
      if (resolvedRef.current) {
        return;
      }

      resolvedRef.current = true;
      emitWebBridgeResult({
        status: "success",
        handshakeId,
        resolvedClerkId: userId ?? undefined,
      });
      redirectToHome(router);
      return;
    }

    if (!ticket) {
      setError({
        message: "Token inválido. Tente novamente.",
        reasonCode: "ticket_missing",
      });
      emitBridgeFailure("ticket_missing");
      return;
    }

    if (!isLoaded || !signIn || !setActive) return;

    // In development React can run effects more than once; never consume
    // the same one-time ticket multiple times.
    const executionKey = `${handshakeId ?? "none"}:${ticket}`;
    if (attemptedKeyRef.current === executionKey || resolvedRef.current) {
      return;
    }

    const rootController = new AbortController();

    if (isSignedIn) {
      if (expectedClerkId && userId !== expectedClerkId) {
        void (async () => {
          if (sigVerifyInFlightRef.current || resolvedRef.current) {
            return;
          }
          sigVerifyInFlightRef.current = true;
          const controller = createLinkedAbortController(rootController.signal);
          let sigValid = false;
          try {
            sigValid = await withTimeout(
              verifyBridgeSig(
                handshakeId,
                expectedClerkId,
                bridgeSig,
                controller.signal
              ),
              IDENTITY_CHECK_TIMEOUT_MS,
              "bridge_sig_verify"
            );
          } catch {
            sigValid = false;
          } finally {
            controller.abort();
            sigVerifyInFlightRef.current = false;
          }
          if (rootController.signal.aborted) {
            return;
          }
          if (!sigValid) {
            console.warn(
              "[MOBILE_BRIDGE_PAGE] Rejected sign-out: invalid bridge signature",
              { handshakeId: handshakeId ?? "none" }
            );
            emitBridgeFailure("ticket_invalid");
            return;
          }
          console.info(
            "[MOBILE_BRIDGE_PAGE] Signing out residual web session",
            {
              handshakeId: handshakeId ?? "none",
              identityMismatched: true,
            }
          );
          void signOut();
        })();
      } else {
        const verifyExistingSession = async () => {
          if (verifyInFlightRef.current || resolvedRef.current) {
            return;
          }
          verifyInFlightRef.current = true;
          const controller = createLinkedAbortController(rootController.signal);
          let resolution: VerifyResolution;
          try {
            resolution = await verifyAndResolveExistingSession({
              handshakeId,
              expectedClerkId,
              userId: userId ?? undefined,
              router,
              signOut,
              failIdentityMismatch,
              needsSetupLogMessage:
                "[MOBILE_BRIDGE_PAGE] Existing session lacks DB user, redirecting to /welcome",
              signal: controller.signal,
            });
          } finally {
            controller.abort();
            verifyInFlightRef.current = false;
          }
          if (rootController.signal.aborted) {
            return;
          }
          if (resolution.status === "resolved") {
            resolvedRef.current = true;
            return;
          }
          setError({
            message: "Não foi possível autenticar. Tente novamente.",
            reasonCode: resolution.reasonCode,
          });
          emitBridgeFailure(resolution.reasonCode);
        };

        void verifyExistingSession();
      }
      return () => {
        rootController.abort();
      };
    }

    attemptedKeyRef.current = executionKey;

    const run = async () => {
      console.info("[MOBILE_BRIDGE_PAGE] Executing ticket sign-in", {
        handshakeId: handshakeId ?? "none",
      });
      try {
        const result = await withTimeout(
          signIn.create({
            strategy: "ticket",
            ticket,
          }),
          BRIDGE_SIGN_IN_TIMEOUT_MS,
          "bridge_sign_in"
        );

        if (result.status === "complete" && result.createdSessionId) {
          await setActive({ session: result.createdSessionId });
          const identityController = createLinkedAbortController(
            rootController.signal
          );
          let identity: CurrentIdentity;
          try {
            identity = await withTimeout(
              fetchCurrentIdentity(identityController.signal),
              BRIDGE_SIGN_IN_TIMEOUT_MS,
              "identity_check"
            );
          } finally {
            identityController.abort();
          }
          if (rootController.signal.aborted) {
            return;
          }
          if (expectedClerkId && identity.clerkId !== expectedClerkId) {
            await signOut();
            failIdentityMismatch({
              resolvedClerkId: identity.clerkId,
            });
            return;
          }
          resolvedRef.current = true;
          console.info("[MOBILE_BRIDGE_PAGE] Ticket sign-in completed", {
            handshakeId: handshakeId ?? "none",
            identityVerified: true,
          });
          emitWebBridgeResult({
            status: "success",
            handshakeId,
            expectedClerkId,
            resolvedClerkId: identity.clerkId,
          });
          redirectToHome(router);
          return;
        }

        if (rootController.signal.aborted) {
          return;
        }
        setError({
          message: "Não foi possível autenticar. Tente novamente.",
          reasonCode: "ticket_incomplete",
        });
        emitBridgeFailure("ticket_incomplete");
      } catch (err) {
        if (rootController.signal.aborted) {
          return;
        }
        if (isUnknownUserError(err)) {
          resolvedRef.current = true;
          emitNeedsSetupAndRedirect({
            router,
            handshakeId,
            expectedClerkId,
            resolvedClerkId: userId ?? undefined,
            logMessage:
              "[MOBILE_BRIDGE_PAGE] Authenticated identity lacks DB user, redirecting to /welcome",
          });
          return;
        }
        if (isAlreadySignedInError(err)) {
          console.info(
            "[MOBILE_BRIDGE_PAGE] Ticket sign-in skipped: existing session detected",
            { handshakeId: handshakeId ?? "none" }
          );
          // Reject the implicit session entirely when the native side did not
          // bind the bridge to an expected Clerk identity. Without the ticket
          // being consumed, accepting an unknown residual session would let a
          // stale cookie hijack the new handshake.
          if (!expectedClerkId) {
            console.warn(
              "[MOBILE_BRIDGE_PAGE] Rejecting residual session: expectedClerkId missing",
              { handshakeId: handshakeId ?? "none" }
            );
            try {
              await signOut();
            } catch {
              // best-effort sign-out
            }
            emitBridgeFailure("identity_mismatch");
            return;
          }
          const raceController = createLinkedAbortController(
            rootController.signal
          );
          let resolution: VerifyResolution;
          try {
            resolution = await verifyAndResolveExistingSession({
              handshakeId,
              expectedClerkId,
              userId: userId ?? undefined,
              router,
              signOut,
              failIdentityMismatch,
              needsSetupLogMessage:
                "[MOBILE_BRIDGE_PAGE] Existing session lacks DB user after ticket race, redirecting to /welcome",
              signal: raceController.signal,
            });
          } finally {
            raceController.abort();
          }
          if (rootController.signal.aborted) {
            return;
          }
          if (resolution.status === "resolved") {
            resolvedRef.current = true;
            return;
          }
          console.error(
            "[MOBILE_BRIDGE_PAGE] Identity verification failed after existing session",
            resolution.error
          );
          setError({
            message: "Não foi possível autenticar. Tente novamente.",
            reasonCode: resolution.reasonCode,
          });
          emitBridgeFailure(resolution.reasonCode);
          return;
        }
        console.error("[MOBILE_BRIDGE_PAGE] Ticket sign-in failed", err);
        const reasonCode = resolveBridgeReasonCode(err);
        setError({
          message: "Não foi possível autenticar. Tente novamente.",
          reasonCode,
        });
        emitBridgeFailure(reasonCode);
      }
    };

    run();

    return () => {
      rootController.abort();
    };
  }, [
    expectedClerkId,
    emitBridgeFailure,
    failIdentityMismatch,
    bridgeSig,
    handshakeId,
    isLoaded,
    isSignedIn,
    router,
    setActive,
    signIn,
    signOut,
    ticket,
    userId,
  ]);

  if (error) {
    const handleRetry = async () => {
      console.info("[MOBILE_BRIDGE_PAGE] Identity retry requested", {
        handshakeId: handshakeId ?? "none",
      });
      emitBridgeFailure("retry_requested");
      try {
        await signOut();
      } catch {
        // Native will restart the handshake; local sign-out is best effort.
      }
    };

    if (error.reasonCode === "identity_mismatch") {
      return (
        <div className="flex min-h-svh items-center justify-center bg-background px-6">
          <div className="w-full max-w-sm space-y-4 text-center">
            <Image
              src="/icons/logo_positivo.svg"
              alt="Teller"
              width={180}
              height={64}
              className="mx-auto h-12 w-auto"
            />
            <p className="text-sm text-destructive">{error.message}</p>
            <button
              type="button"
              onClick={() => void handleRetry()}
              className="inline-flex w-full items-center justify-center rounded-md bg-primary px-4 py-3 text-sm font-medium text-primary-foreground"
            >
              Tentar novamente
            </button>
          </div>
        </div>
      );
    }

    const handleOAuthSignIn = async (strategy: OAuthStrategy) => {
      const provider = strategy === "oauth_google" ? "google" : "apple";
      if (isSubmitting) {
        return;
      }
      if (!isLoaded || !signIn) {
        setError({
          message: "Não foi possível autenticar. Tente novamente.",
          reasonCode: "clerk_unavailable",
        });
        return;
      }

      setIsSubmitting(true);
      const recoveryUrl = new URL("/mobile-bridge", window.location.origin);
      if (handshakeId) {
        recoveryUrl.searchParams.set("handshakeId", handshakeId);
      }
      const targetUrl = recoveryUrl.toString();
      const completeUrl = new URL("/", window.location.origin).toString();

      console.info("[MOBILE_BRIDGE_PAGE] Starting OAuth recovery attempt", {
        provider,
        handshakeId: handshakeId ?? "none",
      });

      try {
        await signIn.authenticateWithRedirect({
          strategy,
          redirectUrl: targetUrl,
          redirectUrlComplete: completeUrl,
        });
      } catch (oauthError) {
        console.error("[MOBILE_BRIDGE_PAGE] OAuth recovery failed", {
          provider,
          handshakeId: handshakeId ?? "none",
          errorClass: resolveBridgeReasonCode(oauthError),
        });
        emitWebBridgeResult({
          status: "failed",
          reasonCode: resolveBridgeReasonCode(oauthError),
          handshakeId,
        });
        setError({
          message: "Não foi possível autenticar. Tente novamente.",
          reasonCode: "clerk_unavailable",
        });
      } finally {
        setIsSubmitting(false);
      }
    };

    return (
      <div className="relative flex min-h-svh flex-col overflow-hidden bg-background">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-72"
        >
          <div className="absolute inset-0 bg-gradient-to-b from-primary/20 via-background/60 to-background" />
          <div className="absolute -right-12 -top-16 h-56 w-56 rounded-full bg-primary/25 blur-3xl" />
          <div className="absolute left-1/4 top-6 h-44 w-44 rounded-full bg-cyan-400/20 blur-3xl" />
        </div>
        <div className="relative flex flex-1 items-start px-6 pt-8 sm:px-8 sm:pt-10">
          <Image
            src="/icons/logo_positivo.svg"
            alt="Teller"
            width={220}
            height={80}
            className="h-14 w-auto sm:h-16"
          />
        </div>
        <div className="relative px-6 pb-10 sm:px-8 sm:pb-12">
          <div className="mx-auto w-full max-w-sm space-y-5 text-center">
            <div className="space-y-2">
              <h1 className="text-3xl font-semibold leading-tight text-foreground">
                {AUTH_MARKETING_COPY.title}
              </h1>
              <p className="text-sm text-muted-foreground">
                {AUTH_MARKETING_COPY.subtitle}
              </p>
            </div>
            <p className="text-sm text-destructive">{error.message}</p>
            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={() => void handleOAuthSignIn("oauth_google")}
                className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-input bg-background px-4 py-3 text-sm font-medium text-foreground"
              >
                <svg
                  aria-hidden
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  className="h-5 w-5"
                >
                  <path
                    d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"
                    fill="currentColor"
                  />
                </svg>
                Entrar com Google
              </button>
              <button
                type="button"
                onClick={() => void handleOAuthSignIn("oauth_apple")}
                className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-black px-4 py-3 text-sm font-medium text-white"
              >
                <svg
                  aria-hidden
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  className="h-5 w-5"
                >
                  <path
                    d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"
                    fill="currentColor"
                  />
                </svg>
                Entrar com Apple
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
