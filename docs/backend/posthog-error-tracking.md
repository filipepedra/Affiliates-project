## Overview

This document describes the server-side PostHog Error Tracking rollout used in Teller to compare PostHog with Sentry on the main runtime. The implementation is intentionally narrow: it mirrors selected server-side exception boundaries, keeps Sentry as the primary sink, and sends only coarse, privacy-safe context to PostHog. It also documents the local verification route and Inngest validation flow used to exercise the integration before deciding whether PostHog should expand beyond this phase.

## Diagram

```mermaid
flowchart TD
  A[Server runtime failure] --> B{Capture boundary}
  B -->|API route or helper| C[captureServerException]
  B -->|Next onRequestError| D[onRequestError]
  B -->|Inngest sync telemetry| C
  C --> E[Sentry.captureException]
  C --> F[PostHog captureException]
  D --> G[Sentry.captureRequestError]
  D --> F[capturePostHogException]
```

## Scope

- Included:
  - API route handled exceptions mirrored through `captureServerException`
  - `onRequestError` request/runtime capture for App Router server failures
  - Inngest sync telemetry and the dedicated validation function
- Excluded:
  - Browser/client-side exception capture
  - PostHog Logs
  - Replacing or downgrading Sentry
  - One-off scripts and CLIs outside the main runtime

## Environment flags

### Sentry build-time safeguards

- `SENTRY_UPLOAD_SOURCEMAPS`: set to `true` only when the build environment has enough memory for Sentry source map upload. It defaults to disabled in `next.config.mjs` so constrained Vercel builders do not fail deployment while uploading or finalizing source maps.
- `NEXT_EXPERIMENTAL_BUILD_PARALLELISM`: set to `true` only to re-enable Next.js experimental parallel server compiles/build traces on higher-memory build machines. It defaults to disabled to reduce Vercel build memory pressure.

These flags affect build behavior only; runtime Sentry capture remains configured through the normal server/client Sentry configuration files.

### PostHog rollout flags

- `NEXT_PUBLIC_POSTHOG_KEY`: required for all PostHog server captures
- `NEXT_PUBLIC_POSTHOG_HOST`: PostHog host used by both browser and server clients
- `POSTHOG_ERROR_TRACKING_ENABLED`: explicit server-side gate for this rollout
- `POSTHOG_VERIFICATION_ENABLED`: explicit non-production gate for the verification route and Inngest validation hook

PostHog error tracking is enabled only when:

1. `POSTHOG_ERROR_TRACKING_ENABLED=true`
2. `NEXT_PUBLIC_POSTHOG_KEY` is present

This keeps the rollout opt-in outside production and prevents accidental noise while the comparison with Sentry is still in progress.

## Helper contract

The rollout uses two shared server helpers:

- `src/lib/posthog.ts`
  - `capturePostHogException(error, context)`: sends a privacy-safe exception directly to PostHog
  - `captureServerAnalyticsEvent(...)`: existing server analytics helper, unchanged
- `src/lib/telemetry/server-exception.ts`
  - `captureServerException(error, context)`: mirrors the same exception to Sentry and PostHog while keeping the Sentry integration out of the PostHog module

The shared exception context supports:

- `distinctId`
- `source`: `api-route`, `server-component`, `server-action`, or `inngest`
- `feature`
- `route`
- `functionName`
- `userId`
- `jobId`
- `syncRunId`
- `sentry.level`, `sentry.tags`, `sentry.extra`

PostHog receives only canonical coarse fields from the exception context (`source`, `feature`, `route`, `functionName`, `userId`, `jobId`, `syncRunId`). Sentry-only metadata stays in Sentry. Sensitive keys such as request bodies, tokens, passwords, cookies, CPF/CNPJ-like fields, raw payloads, and detailed descriptions are dropped before capture.

## Distinct ID rules

- Authenticated HTTP flows: use the Clerk `userId`
- Inngest flows with `userId` in event/context: use that `userId`
- Inngest/system flows without a user: fall back to `inngest:<functionName>`
- Other server-side flows without a user: fall back to `system:<feature>`

These defaults make issue grouping more stable in PostHog without sending raw request metadata.

## Validation routes and local runbook

### API verification route

- Route: `/api/test/posthog-error-tracking`
- Availability: non-production only with `POSTHOG_VERIFICATION_ENABLED=true`
- Modes:
  - `?mode=handled`: captures a handled failure through `captureServerException` and returns HTTP `500`
  - `?mode=throw`: performs a best-effort explicit PostHog capture for the verification exception and then rethrows it, so the runtime still fails visibly even when `onRequestError` does not create a separate issue for API route throws

### Inngest validation function

- Event name: `posthog/error-tracking.test`
- Function id: `posthog-error-tracking-test`
- Availability: registered only when `POSTHOG_VERIFICATION_ENABLED=true` outside production
- Behavior: captures the exception through `captureServerException` and then throws so the local job visibly fails

### Local validation steps

1. Start the app with `npm run dev`
2. Start the worker with `npm run inngest:dev -- -u http://localhost:<port>/api/inngest`
3. Set `POSTHOG_VERIFICATION_ENABLED=true` for the local session
4. Log in via `/demo-login`
5. Open:
   - `http://localhost:<port>/api/test/posthog-error-tracking?mode=handled`
   - `http://localhost:<port>/api/test/posthog-error-tracking?mode=throw`
6. Trigger the Inngest validation event `posthog/error-tracking.test`
7. Compare the same failures in Sentry and PostHog

## Privacy and logging constraints

- Keep Sentry as the primary exception sink in this phase
- Use PostHog for side-by-side comparison only
- Do not send:
  - Open Finance payloads
  - tokens, secrets, or credentials
  - full request bodies
  - raw financial descriptions or detailed transaction metadata
- Keep operational breadcrumbs in internal logs when needed, but keep PostHog exception properties coarse and privacy-safe
