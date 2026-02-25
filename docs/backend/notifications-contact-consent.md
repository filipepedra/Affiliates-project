# Notifications Contact And Consent Persistence (PR3)

## Overview

This document describes the Prisma persistence introduced in PR3 for notification contact eligibility and WhatsApp consent state/history. It adds contact fields directly to `User` for the current effective phone and current WhatsApp opt-in state, plus an immutable `NotificationConsentEvent` audit table for consent changes. The schema is channel-aware (`NotificationChannel`) so future channels can reuse the same event model without changing the audit pattern.

PR3 is intentionally schema-only: it does not implement phone normalization/validation, contact resolution, UI flows, delivery orchestration, or provider integrations. Runtime logic for normalization and input validation is deferred to PR298.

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

- Phone normalization and validation rules (including Brazil defaults like `+55`) (PR298)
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

## Runtime Follow-up (PR298)

PR298 should implement:

- Phone normalization and validation
- Privacy-safe logging for invalid/unsupported phone inputs
- API/UI flows for fallback phone entry and consent capture
- Event insertion and current-state updates for `NotificationConsentEvent` + `User.whatsappOptIn*` (including `whatsappOptInAt = NULL` on opt-out)
