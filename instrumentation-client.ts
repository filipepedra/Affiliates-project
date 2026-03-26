// This file configures the initialization of Sentry on the client.
// The config you add here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN || process.env.SENTRY_DSN;
const enabled = process.env.NODE_ENV === "production" && !!dsn;

Sentry.init({
  dsn,
  enabled,
  integrations: [Sentry.replayIntegration()],
  tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE || 1),
  replaysSessionSampleRate: Number(
    process.env.SENTRY_REPLAYS_SESSION_SAMPLE_RATE || 0.1
  ),
  replaysOnErrorSampleRate: Number(
    process.env.SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE || 1
  ),
  debug: false,
});

// Required for navigation instrumentation per Sentry Next.js SDK
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
