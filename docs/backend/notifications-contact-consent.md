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

- Eligible to receive: `User.phone IS NOT NULL` and `User.whatsappOptIn = true`
- Ineligible to receive: missing phone and/or `whatsappOptIn = false`
- Delivery failure reporting still depends on PR2 delivery statuses (`FAILED`, `SKIPPED`, etc.)

## Example Scenarios

### Clerk-only contact

- `phone` set to normalized E.164 value
- `phoneSource = CLERK`
- `whatsappOptIn` can remain `false`

### Fallback-only contact

- `phone` set to normalized E.164 value
- `phoneSource = USER_INPUT`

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

The recurring scheduler and the settings `GET /api/settings/notifications` route can materialize a valid Clerk phone into `User.phone` before runtime, but runtime policy remains the final eligibility boundary.

Still pending in downstream PRs (for example `#299`, `#293`):

- API/UI flows for fallback phone entry and consent capture
- Delivery integration side-effects (provider send path)

## Dedicated Settings Flow (PR299)

PR299 adds a dedicated `GET/PATCH /api/settings/notifications` route for the in-app settings drawer.

Route behavior:

- `GET` returns a notification settings snapshot with:
  - the first valid Clerk phone detected at runtime
  - the persisted fallback phone only when `User.phoneSource = USER_INPUT`
  - the current effective phone after applying resolver priority (`fallback -> Clerk -> none`)
  - `whatsappOptIn`, `hasValidPhone`, and a PT-BR disabled reason when no valid phone exists
- `PATCH` supports create, update, and remove fallback phone in one request
- when `fallbackPhone` is saved (non-null), `whatsappOptIn` is forced to `true` automatically
- `whatsappOptIn` remains optional in payload for compatibility; it is still honored when no fallback phone is provided
- blank fallback input is treated as fallback removal (`null`)
- `whatsappOptIn = true` is rejected unless the resulting effective phone is valid

Persistence rules in this flow:

- The route persists app-managed fallback data:
  - valid fallback input sets `User.phone` to normalized E.164 and `User.phoneSource = USER_INPUT`
  - removing the fallback sets `User.phone = NULL` and `User.phoneSource = NULL`
- `GET` may persist a Clerk-detected phone by setting `User.phone` and `User.phoneSource = CLERK` when:
  - fallback source is not `USER_INPUT`
  - a valid Clerk phone is detected
  - persisted values are stale or missing
- `whatsappOptInAt` is set when changing from opted out to opted in
- `whatsappOptInAt` is preserved when remaining opted in
- `whatsappOptInAt` is cleared whenever the saved state is opted out
- `NotificationConsentEvent` is inserted only when the opt-in boolean changes and the contact source can be attributed truthfully

This keeps manual user input as the higher-priority runtime source while making fallback phone save the single action that both sets the primary WhatsApp number and enables consent for WhatsApp delivery.
