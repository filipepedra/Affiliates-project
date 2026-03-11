import { PostHog } from "posthog-node";

let cachedPosthogClient: PostHog | null = null;

// NOTE: This is a Node.js client, so you can use it for sending events from the server side to PostHog.
// WARNING: NEXT_PUBLIC_POSTHOG_KEY is acceptable here because it's a public key designed for PostHog client/server usage.
// For production, consider using a separate server-only PostHog key if available from PostHog.
export default function PostHogClient() {
  if (cachedPosthogClient) {
    return cachedPosthogClient;
  }

  if (!process.env.NEXT_PUBLIC_POSTHOG_KEY) {
    console.warn(
      "[PostHogClient] NEXT_PUBLIC_POSTHOG_KEY not configured. PostHog events will not be sent."
    );
    // Return a no-op client to prevent errors
    cachedPosthogClient = new PostHog("noop", {
      host: process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.posthog.com",
      flushAt: 1,
      flushInterval: 0,
    });
    return cachedPosthogClient;
  }

  cachedPosthogClient = new PostHog(process.env.NEXT_PUBLIC_POSTHOG_KEY, {
    host: process.env.NEXT_PUBLIC_POSTHOG_HOST,
    flushAt: 1,
    flushInterval: 0,
  });
  return cachedPosthogClient;
}

export function captureServerAnalyticsEvent(params: {
  event: string;
  properties?: Record<string, unknown>;
  distinctId?: string;
}): void {
  try {
    PostHogClient().capture({
      distinctId: params.distinctId ?? "notifications-weekly-digest-server",
      event: params.event,
      properties: params.properties,
    });
  } catch (error) {
    console.warn("[PostHogClient] capture_failed", {
      event: params.event,
      errorClass: error instanceof Error ? error.name : "unknown_error",
    });
  }
}
