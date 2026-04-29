# Notifications Contact And Consent Persistence (PR3)

## Overview

This document describes the Prisma persistence introduced in PR3 for notification contact eligibility and WhatsApp consent state/history. It adds contact fields directly to `User` for the current effective phone and current WhatsApp opt-in state, plus an immutable `NotificationConsentEvent` audit table for consent changes. The schema is channel-aware (`NotificationChannel`) so future channels can reuse the same event model without changing the audit pattern.

PR3 is intentionally schema-only: it does not implement phone normalization/validation, contact resolution, UI flows, delivery orchestration, or provider integrations. Runtime phone resolution/normalization is now implemented in PR298 as a headless capability (`resolve-user-phone`) consumed by downstream policy work, including the `weekly_digest` WhatsApp eligibility checks in PR290. PR299 adds the first dedicated app flow for notification settings, but it still keeps the persistence model and adapter boundaries defined here.

## Diagram

```mermaid
flowchart TD
    U["User<br/>phone / phoneSource<br/>whatsappOptIn / whatsappOptInAt"] --> CE["NotificationConsentEvent<br/>(immutable audit row)"]
    CE --> CH["NotificationChannel<br/>WHATSAPP (future channels later)"]
```

## Schema Scope

### In scope (PR3)

- `User.phone` (nullable, unique) for the normalized notification phone (E.164)
- `User.phoneSource` (`NotificationContactSource`) for contact provenance (`CLERK` or `USER_INPUT`)
- `User.whatsappOptIn` and `User.whatsappOptInAt` for current effective WhatsApp consent state
- `NotificationConsentEvent` immutable audit/history rows for opt-in/opt-out changes
- Channel-aware consent history via `NotificationConsentEvent.channel` (`NotificationChannel`)

### Out of scope (PR3)

- Phone normalization and validation rules (including Brazil defaults like `+55`) (implemented in PR298)
- Raw phone storage (`rawPhone`) or multi-phone support
- Runtime contact resolver / eligibility policy services
- API/UI flows to collect or update consent
- WhatsApp sending and provider integrations
- Additional telemetry/performance indexes beyond `User.phone` unique constraint

## User Contact Fields

## `User.phone`

- Stores only the normalized phone in E.164 format
- Nullable to support no Clerk phone, no user fallback phone, or invalid upstream phone treated as unavailable by runtime logic
- Unique across users when non-null (multiple `NULL` values are allowed by Postgres)

## `User.phoneSource`

- Enum: `NotificationContactSource`
- Values:
  - `CLERK`
  - `USER_INPUT`
- Nullable when `User.phone` is `NULL`

## Current WhatsApp Consent State On `User`

- `whatsappOptIn` (`Boolean`, default `false`) stores the current effective opt-in state
- `whatsappOptInAt` (`DateTime?`) stores the timestamp of the current active opt-in
- `whatsappOptInAt` must be `NULL` when `whatsappOptIn = false`
- Historical opt-in/opt-out events are preserved in `NotificationConsentEvent`

## Consent Audit History

## `NotificationConsentEvent`

Immutable event table for consent changes.

Fields:

- `userId` → `User` (cascade delete)
- `channel` (`NotificationChannel`) for channel-specific consent history (PR3 uses `WHATSAPP`)
- `eventType` (`NotificationConsentEventType`: `OPT_IN` / `OPT_OUT`)
- `source` (`NotificationContactSource`: `CLERK` / `USER_INPUT`)
- `occurredAt` for the real event timestamp
- `createdAt` for persistence timestamp

PR3 intentionally does not include a `meta` column in this table.

## Eligibility Semantics (With PR2)

PR3 provides the contact/consent primitives used by future eligibility logic. Combined with PR2 operational persistence (`NotificationRun` / `NotificationDelivery`):

- Runtime compatibility gate today: `User.phone IS NOT NULL` and `User.whatsappOptIn = true`
- `User.whatsappOptIn` is mirrored from `NotificationPreference(notificationKind="weekly_digest").enabled` in settings PATCH, scheduler materialization, and backfill writes
- Canonical settings source of truth is `NotificationPreference`; `User.whatsappOptIn` remains a compatibility mirror for current weekly policy consumers
- Ineligible to receive: missing phone and/or `whatsappOptIn = false`
- Delivery failure reporting still depends on PR2 delivery statuses (`FAILED`, `SKIPPED`, etc.)

## Example Scenarios

### Clerk-only contact

- `phone` set to normalized E.164 value
- `phoneSource = CLERK`
- `whatsappOptIn` is automatically enabled when the scheduler or backfill materializes the Clerk phone and no prior explicit WhatsApp `OPT_OUT` exists

### Fallback-only contact

- `phone` set to normalized E.164 value
- `phoneSource = USER_INPUT`
- Saving a valid fallback phone through settings automatically enables `weekly_digest` unless the user has a prior explicit WhatsApp `OPT_OUT`

### No opt-in

- `phone` may be set or `NULL`
- `whatsappOptIn = false`
- `whatsappOptInAt = NULL` is valid

### No phone / no opt-in

- `phone = NULL`
- `phoneSource = NULL`
- `whatsappOptIn = false`

This represents a user who is currently ineligible for WhatsApp notifications.

## Runtime Follow-up (After PR298)

PR298 now provides:

- Headless phone resolver (`resolve-user-phone`) with source priority `fallback user input -> Clerk -> none`
- E.164 normalization/validation using `libphonenumber-js` with default BR parsing when number has no country prefix
- Structured resolution output (`status`, `source`, `reasons[]`, `consentState`) for policy consumers
- Privacy-safe fallback/resolution logs and Sentry capture for unexpected Clerk adapter failures

PR290 now adds the first downstream policy consumer:

- `weekly_digest` WhatsApp eligibility reads `resolve-user-phone` output directly
- Snapshot sufficiency requires both `income.status` and `expenses.status` to be `available`
- Read-only dedupe/suppression checks use `NotificationDelivery` history (`QUEUED` / `SENT`) as the blocking source of truth

The recurring scheduler may materialize a valid Clerk phone into `User.phone` before runtime and auto-enable `weekly_digest` when no prior explicit WhatsApp `OPT_OUT` exists, but runtime policy remains the final eligibility boundary.

Still pending in downstream PRs (for example `#299`, `#293`):

- API/UI flows for fallback phone entry and consent capture
- Delivery integration side-effects (provider send path)

## Dedicated Settings Flow (PR299)

PR299 started a dedicated `GET/PATCH /api/settings/notifications` route for the in-app settings page (`/notifications`).
The current contract is now toggle-first and explicitly split between phone setup and notification activation.

Route behavior:

- `GET` returns a notification settings snapshot with:
  - the first valid Clerk phone detected at runtime
  - the persisted fallback phone only when `User.phoneSource = USER_INPUT`
  - the current effective phone after applying resolver priority (`fallback -> Clerk -> none`)
  - serialized phone objects in the shape `{ e164, display }`, with `effectivePhone.source` indicating `CLERK` or `USER_INPUT`
  - `channelReadiness.whatsapp` (`ready`, status label, blocking reason list)
  - per-notification preferences in `notificationPreferences`, keyed by `notificationKind` (`weekly_digest` in V1)
- `PATCH` accepts partial updates:
  - phone path: `fallbackPhone`
  - preference path: `notificationPreferences.weekly_digest`
- enabling `notificationPreferences.weekly_digest=true` is rejected immediately on toggle attempt when no effective valid phone exists
- saving a valid `fallbackPhone` auto-enables `notificationPreferences.weekly_digest` even when the request omits the preference or sends `weekly_digest=false`, unless an existing WhatsApp `OPT_OUT` audit event exists

Persistence rules in this flow:

- The route persists app-managed fallback data:
  - valid fallback input sets `User.phone` to normalized E.164 and `User.phoneSource = USER_INPUT`
  - removing the fallback sets `User.phone = NULL` and `User.phoneSource = NULL`
- `GET` is read-only and does not persist Clerk phone materialization writes
- `NotificationPreference` now stores per-notification enabled state (`notificationKind`, `enabled`) and is the source of truth for settings UI toggles
- `User.whatsappOptIn` is still mirrored from `weekly_digest` preference for runtime compatibility in current weekly policy consumers
- Automatic opt-in writes update `User.whatsappOptIn=true`, set `User.whatsappOptInAt`, upsert `NotificationPreference(weekly_digest).enabled=true`, and create one `NotificationConsentEvent(OPT_IN)` in the same transaction
- Automatic opt-in from manual settings input uses audit source `USER_INPUT`; automatic opt-in from Clerk materialization/backfill uses audit source `CLERK`
- Any existing `NotificationConsentEvent` with `channel=WHATSAPP` and `eventType=OPT_OUT` blocks automatic opt-in, preserving intentional opt-outs
- `whatsappOptInAt` is set when changing from opted out to opted in
- `whatsappOptInAt` is preserved when remaining opted in
- `whatsappOptInAt` is cleared whenever the saved state is opted out
- `NotificationConsentEvent` is inserted only when the opt-in boolean changes and the contact source can be attributed truthfully

This keeps manual user input as the higher-priority runtime source while treating a valid saved phone as implicit weekly digest consent unless the audit trail records an intentional opt-out.
