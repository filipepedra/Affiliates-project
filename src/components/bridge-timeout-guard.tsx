"use client";

import { useAuth } from "@clerk/nextjs";
import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import { SENTRY_WEB_APP_STUCK } from "@/lib/mobile-bridge-observability";

type BridgeWindow = Window & {
  ReactNativeWebView?: { postMessage: (message: string) => void };
};

const BRIDGE_STUCK_TIMEOUT_MS = 8_000;

export function BridgeTimeoutGuard() {
  const { isLoaded } = useAuth();

  useEffect(() => {
    if (isLoaded) return;
    const bridgeWindow = window as BridgeWindow;
    const webView = bridgeWindow.ReactNativeWebView;
    if (!webView) return;

    const startedAt = Date.now();

    const timer = setTimeout(() => {
      if (isLoaded) return;

      Sentry.captureMessage(SENTRY_WEB_APP_STUCK, {
        level: "error",
        tags: { issue: SENTRY_WEB_APP_STUCK },
        extra: {
          waitedMs: Date.now() - startedAt,
          pathname: window.location.pathname,
          isLoaded,
        },
      });

      webView.postMessage(
        JSON.stringify({ type: "web.app_stuck", version: "1.0", payload: {} })
      );
    }, BRIDGE_STUCK_TIMEOUT_MS);

    return () => clearTimeout(timer);
  }, [isLoaded]);

  return null;
}
