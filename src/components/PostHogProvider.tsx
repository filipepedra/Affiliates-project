"use client";

import posthog from "posthog-js";
import { PostHogProvider as PHProvider } from "posthog-js/react";
import { useEffect } from "react";

export function PostHogProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const isProduction = process.env.NODE_ENV === "production";
    const isOptInEnabled = process.env.NEXT_PUBLIC_POSTHOG_ENABLED === "true";
    const isPostHogEnabled = isProduction || isOptInEnabled;
    const posthogKey = process.env.NEXT_PUBLIC_POSTHOG_KEY;
    const posthogHost = process.env.NEXT_PUBLIC_POSTHOG_HOST;

    // PostHog is enabled by default in production and opt-in elsewhere.
    if (!isPostHogEnabled) {
      return;
    }

    if (!posthogKey) {
      console.warn(
        "[PostHogProvider] NEXT_PUBLIC_POSTHOG_KEY is not configured while PostHog is enabled."
      );
      return;
    }

    posthog.init(posthogKey, {
      api_host: posthogHost,
      defaults: "2025-05-24",
      capture_exceptions: true, // enables capturing exceptions using Error Tracking
      debug: process.env.NODE_ENV === "development",
    });
  }, []);

  return <PHProvider client={posthog}>{children}</PHProvider>;
}
