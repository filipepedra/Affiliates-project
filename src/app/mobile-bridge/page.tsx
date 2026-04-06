"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useAuth, useSignIn } from "@clerk/nextjs";
import {
  emitWebBridgeResult,
  emitWebLogoutIntent,
} from "@/lib/mobile-bridge-events";

type BridgeReasonCode =
  | "ticket_missing"
  | "ticket_invalid"
  | "ticket_expired"
  | "ticket_incomplete"
  | "clerk_unavailable"
  | "retry_requested"
  | "reauth_requested"
  | "unknown";

type BridgeErrorState = {
  message: string;
  reasonCode: BridgeReasonCode;
};

const CLERK_LOAD_TIMEOUT_MS = 8000;
const BRIDGE_SIGN_IN_TIMEOUT_MS = 15000;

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
  const { isSignedIn } = useAuth();
  const { signIn, isLoaded, setActive } = useSignIn();
  const [error, setError] = useState<BridgeErrorState | null>(null);
  const [actionHint, setActionHint] = useState<string | null>(null);
  const attemptedKeyRef = useRef<string | null>(null);
  const resolvedRef = useRef(false);

  useEffect(() => {
    const ticket = searchParams.get("ticket");
    const handshakeId = searchParams.get("handshakeId") ?? undefined;

    if (!ticket || error) {
      return;
    }

    if (isLoaded && signIn && setActive) {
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
  }, [error, isLoaded, searchParams, setActive, signIn]);

  useEffect(() => {
    const ticket = searchParams.get("ticket");
    const handshakeId = searchParams.get("handshakeId") ?? undefined;

    const emitBridgeFailure = (reasonCode: BridgeReasonCode) => {
      emitWebBridgeResult({
        status: "failed",
        reasonCode,
        handshakeId,
      });
    };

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

    if (isSignedIn) {
      resolvedRef.current = true;
      emitWebBridgeResult({
        status: "success",
        handshakeId,
      });
      router.replace("/");
      return;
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
          resolvedRef.current = true;
          console.info("[MOBILE_BRIDGE_PAGE] Ticket sign-in completed", {
            handshakeId: handshakeId ?? "none",
          });
          emitWebBridgeResult({
            status: "success",
            handshakeId,
          });
          router.replace("/");
          return;
        }

        setError({
          message: "Não foi possível autenticar. Tente novamente.",
          reasonCode: "ticket_incomplete",
        });
        emitBridgeFailure("ticket_incomplete");
      } catch (err) {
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
  }, [searchParams, isLoaded, signIn, setActive, router, isSignedIn]);

  if (error) {
    const handshakeId = searchParams.get("handshakeId") ?? undefined;

    const handleRetry = () => {
      setActionHint("Solicitando nova tentativa no app...");
      const posted = emitWebBridgeResult({
        status: "failed",
        reasonCode: "retry_requested",
        handshakeId,
      });

      if (!posted) {
        window.location.reload();
      }
    };

    const handleReauthenticate = () => {
      setActionHint("Solicitando novo login no app...");
      emitWebLogoutIntent("user");
      const posted = emitWebBridgeResult({
        status: "failed",
        reasonCode: "reauth_requested",
        handshakeId,
      });

      if (!posted) {
        router.replace("/");
      }
    };

    return (
      <div className="flex min-h-svh items-center justify-center bg-background p-6">
        <div className="w-full max-w-sm space-y-4 text-center">
          <p className="text-sm text-destructive">{error.message}</p>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
            >
              Sincronizar sessão
            </button>
            <button
              type="button"
              onClick={handleReauthenticate}
              className="inline-flex items-center justify-center rounded-md border border-border px-4 py-2 text-sm font-medium"
            >
              Entrar novamente
            </button>
          </div>
          {actionHint ? (
            <p className="text-xs text-muted-foreground">{actionHint}</p>
          ) : null}
          <p className="text-[11px] text-muted-foreground">
            Código: {error.reasonCode}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-background p-6">
      <p className="text-sm text-muted-foreground">Conectando...</p>
    </div>
  );
}
