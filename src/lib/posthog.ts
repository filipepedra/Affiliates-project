import { PostHog } from "posthog-node";

// NOTE: This is a Node.js client, so you can use it for sending events from the server side to PostHog.
// WARNING: NEXT_PUBLIC_POSTHOG_KEY is acceptable here because it's a public key designed for PostHog client/server usage.
// For production, consider using a separate server-only PostHog key if available from PostHog.
export default function PostHogClient() {
  if (!process.env.NEXT_PUBLIC_POSTHOG_KEY) {
    console.warn(
      "[PostHogClient] NEXT_PUBLIC_POSTHOG_KEY not configured. PostHog events will not be sent."
    );
    // Return a no-op client to prevent errors
    return new PostHog("noop", {
      host: process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.posthog.com",
      flushAt: 1,
      flushInterval: 0,
    });
  }

  const posthogClient = new PostHog(process.env.NEXT_PUBLIC_POSTHOG_KEY, {
    host: process.env.NEXT_PUBLIC_POSTHOG_HOST,
    flushAt: 1,
    flushInterval: 0,
  });
  return posthogClient;
}
