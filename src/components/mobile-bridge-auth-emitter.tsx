"use client";

import { useAuth } from "@clerk/nextjs";
import * as Sentry from "@sentry/nextjs";
import { useEffect, useRef } from "react";
import {
  emitWebAuthStateWithIdentity,
  emitWebReady,
} from "@/lib/mobile-bridge-events";
import { SENTRY_CLERK_SLOW_INIT } from "@/lib/mobile-bridge-observability";

const CLERK_SLOW_INIT_THRESHOLD_MS = 3_000;

export function MobileBridgeAuthEmitter() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const mountedAtRef = useRef(Date.now());
  const hasReportedSlowInitRef = useRef(false);

  useEffect(() => {
    // In React StrictMode (development), this effect can run twice.
    // Native-side handshake dedupe/locks handle duplicate web.ready signals.
    emitWebReady(window.location.pathname);
  }, []);

  useEffect(() => {
    if (!isLoaded) {
      return;
    }

    if (!hasReportedSlowInitRef.current) {
      const elapsed = Date.now() - mountedAtRef.current;
      const bridgeWindow = window as Window & {
        ReactNativeWebView?: unknown;
      };
      if (
        elapsed > CLERK_SLOW_INIT_THRESHOLD_MS &&
        bridgeWindow.ReactNativeWebView
      ) {
        hasReportedSlowInitRef.current = true;
        Sentry.captureMessage(SENTRY_CLERK_SLOW_INIT, {
          level: "warning",
          extra: { elapsedMs: elapsed },
        });
      }
    }

    emitWebAuthStateWithIdentity({
      isAuthenticated: Boolean(isSignedIn),
      clerkId: userId,
    });
  }, [isLoaded, isSignedIn, userId]);

  return null;
}
