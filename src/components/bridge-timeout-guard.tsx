"use client";

import { useAuth } from "@clerk/nextjs";
import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

type BridgeWindow = Window & {
  ReactNativeWebView?: { postMessage: (message: string) => void };
};

const BRIDGE_STUCK_TIMEOUT_MS = 8_000;

export function BridgeTimeoutGuard() {
  const { isLoaded } = useAuth();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const bridgeWindow = window as BridgeWindow;
    if (!bridgeWindow.ReactNativeWebView) return;

    const startedAt = Date.now();

    const timer = setTimeout(() => {
      if (isLoaded) return;

      Sentry.captureMessage("web_app_stuck_after_bridge", {
        level: "error",
        tags: { issue: "web_app_stuck_after_bridge" },
        extra: {
          waitedMs: Date.now() - startedAt,
          pathname: window.location.pathname,
          isLoaded,
        },
      });

      bridgeWindow.ReactNativeWebView!.postMessage(
        JSON.stringify({ type: "web.app_stuck", version: "1" })
      );
    }, BRIDGE_STUCK_TIMEOUT_MS);

    return () => clearTimeout(timer);
  }, [isLoaded]);

  return null;
}
