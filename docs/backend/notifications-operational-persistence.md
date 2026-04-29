# Notifications Operational Persistence (PR2)

## Overview

This document describes the Prisma operational schema introduced in PR2 for the notifications feature. It adds durable execution and delivery tracking with two models: `NotificationRun` (per-user run lifecycle) and `NotificationDelivery` (per-run/per-channel delivery lifecycle), plus `NotificationInteractionReceipt` for webhook-driven dedupe of weekly digest click interactions. The design is intentionally headless and reusable for future agent-driven notification families, while supporting the MVP notification flow immediately.

This PR stores operational metadata only (status, timestamps, dedupe keys, retry counters, errors, and lightweight JSON metadata). It does not store notification content payloads, policy decisions, or contact/consent records. Provider-specific sending integrations now exist in the runtime, but they still persist only sanitized operational metadata through these tables.

Contact eligibility and WhatsApp consent persistence are introduced separately in PR3 (`notifications-contact-consent.md`) so operational delivery tracking (PR2) and user contact/consent state (PR3) can evolve independently.

## Diagram

```mermaid
flowchart TD
    U["User"] --> NR["NotificationRun<br/>(per user + notification window)"]
    NR --> ND1["NotificationDelivery (WHATSAPP)"]
    NR --> NDX["NotificationDelivery (future channels)"]
```

## Schema Scope

### In scope (PR2)

- Prisma enums for notification channel and run/delivery statuses
- `NotificationRun` table for execution lifecycle and run-level dedupe
- `NotificationDelivery` table for channel delivery lifecycle and delivery-level dedupe
- `NotificationInteractionReceipt` table for webhook click dedupe and replay protection
- Indexes for dedupe checks, history, and telemetry queries
- `WHATSAPP` channel support in schema (without real delivery)

### Out of scope (PR2)

- Scheduler jobs, API trigger surfaces, and provider-specific senders using these tables
- Notification policy selection or agent logic
- Contact resolution and WhatsApp consent storage (implemented in PR3 persistence; runtime usage still future work)
- Storage of raw provider request/response bodies or message content
- Storage of snapshot/composed notification payloads

Issue `#291` adds the first headless runtime repositories for `NotificationRun` and `NotificationDelivery`, plus the reusable `runWeeklyDigestForUser(...)` execution path. Issue `#293` adds the first concrete WhatsApp delivery adapter. Repository ownership still stays in the runtime layer: the sender returns normalized provider outcomes and the runtime persists them through these repositories.

## Data Model

## `NotificationRun`

Represents one logical notification execution for a single user and period (for example, a weekly digest for `2026-W08`).

Key responsibilities:

- Track run lifecycle (`PENDING` → `PROCESSING` → terminal status)
- Prevent duplicated runs using `dedupeKey`
- Keep period/type fields queryable for telemetry and audits
- Hold operational metadata in `meta` without persisting message content

Important fields:

- `userId`
- `status` (`NotificationRunStatus`)
- `triggerSource` (`String` in PR2; aligned with PR1 contracts later)
- `notificationType` (`String` in PR2; aligned with PR1 taxonomy later)
- `periodKey` (explicit period identifier like weekly/monthly buckets)
- `dedupeKey` (unique)
- `meta`, `error`
- `startedAt`, `finishedAt`, `createdAt`, `updatedAt`

Indexes:

- Single-field indexes on `userId`, `status`, `createdAt`
- Composite indexes on `userId + status`, `userId + createdAt`, `status + updatedAt`
- Period/type lookup index: `userId + notificationType + periodKey`

## `NotificationDelivery`

Represents one logical delivery for a specific `NotificationRun` and `channel`.

Key responsibilities:

- Track per-channel delivery lifecycle and retry state
- Enforce delivery dedupe and one-row-per-run+channel for the PR2 retry model
- Store operational provider metadata only (no message payload)
- Support nullable `destination` until contact/consent modeling lands in PR3

Important fields:

- `notificationRunId`, `userId`
  - `userId` is intentionally denormalized from `NotificationRun.userId` to support telemetry/dedupe queries without requiring a join
- `channel` (`NotificationChannel`, currently includes `WHATSAPP`)
- `status` (`NotificationDeliveryStatus`)
- `dedupeKey` (unique)
- `periodKey` (mirrors run period for telemetry queries)
- `destination` (nullable in PR2)
- `attemptCount`
- `providerMessageId`, `error`, `meta`
- `queuedAt`, `sentAt`, `failedAt`, `createdAt`, `updatedAt`

Constraints and indexes:

- Unique `dedupeKey`
- Unique `(notificationRunId, channel)` for the one-row retry model
- Indexes for `notificationRunId`, `userId`, `status`, `createdAt`
- Composite indexes for `userId + status`, `userId + channel + createdAt`
- Telemetry index for `channel + status + createdAt`

Consistency note:

- The database schema does not enforce `NotificationDelivery.userId == NotificationRun.userId`

## `NotificationInteractionReceipt`

Represents one logical inbound quick-reply interaction for a specific weekly digest run.

- Unique key: `userId + periodKey + actionKey`
- Dedupes repeat clicks for the same run/action so the follow-up analysis is sent only once
- For scheduled runs, `periodKey` is the canonical week key (`YYYY-MM-DD`)
- For manual retry runs, `periodKey` is the runtime key (`YYYY-MM-DD:manualretry:<runId>`) so an older sent receipt for the same canonical week does not block a newer manual test message
- The canonical week remains available in `actionKey` and receipt `meta.canonicalPeriodKey`
- `sourceMessageId` stores the inbound WhatsApp message id and is unique for replay dedupe
- `meta` stores sanitized webhook/provider audit context for debugging and traceability
- Application logic (future repositories/services/jobs) must keep these fields consistent when creating/updating receipts

## Status Enums

### `NotificationChannel`

- `WHATSAPP`

### `NotificationRunStatus`

- `PENDING`
- `PROCESSING`
- `COMPLETED`
- `FAILED`
- `CANCELED`

### `NotificationDeliveryStatus`

- `PENDING`
- `QUEUED`
- `SENT`
- `FAILED`
- `SKIPPED`

### `NotificationInteractionReceiptStatus`

- `PENDING`
- `PROCESSING`
- `SENT`
- `FAILED`
- `IGNORED`

## Dedupe Strategy

PR2 persists dedupe at two levels:

- Run-level dedupe in `NotificationRun.dedupeKey`
- Delivery-level dedupe in `NotificationDelivery.dedupeKey`

This supports:

- Preventing duplicate generation for the same user/type/period
- Preventing duplicate delivery in the same channel
- Future policy flexibility (run dedupe and delivery dedupe can evolve independently)

The schema stores dedupe keys but does not generate them. Key generation logic now lives in the runtime layer for the current weekly flow.

For the current `weekly_digest` WhatsApp runtime, the delivery dedupe key format is:

- `weekly_digest:whatsapp:${userId}:${periodKey}`

PR290 now uses `NotificationDelivery` as the runtime source of truth for `weekly_digest` WhatsApp suppression:

- Exact-period dedupe blocks when the same user/channel/notification family has a `QUEUED` or `SENT` delivery with the same `periodKey`
- Same-window equivalent suppression blocks when a `QUEUED` or `SENT` delivery exists inside the active period window, even if the persisted `periodKey` differs
- `PENDING`, `FAILED`, and `SKIPPED` rows do not suppress future sends
- Skip outcomes are persisted explicitly as `SKIPPED`; they are not dropped from operational history

## Retry Model (PR2)

PR2 uses a lightweight retry model:

- One `NotificationDelivery` row per `NotificationRun + channel`
- Retries update the same row
- `attemptCount` increments across retries
- Status/timestamps (`queuedAt`, `sentAt`, `failedAt`) and `meta` keep operational traceability

This is compatible with adding a future `NotificationDeliveryAttempt` table later if provider-level attempt history becomes necessary.

## Provider Outcome Metadata (Issue #293)

The first real sender (`Meta Cloud API`) keeps the existing `NotificationDeliveryStatus` enum and stores provider-specific delivery classification in `meta`.

- Accepted synchronous Meta API responses persist as `QUEUED`, not `SENT`
- Expected provider failures still persist as `FAILED`
- Retryability now lives in `meta.failureClass` (`retryable` or `terminal`) because the schema does not yet have a dedicated retry status
- `NotificationDelivery.error` stays a short sanitized string for operators
- `NotificationDelivery.meta` stores normalized machine-readable fields such as:
  - `provider`
  - `providerTemplateName`
  - `providerLanguage`
  - `providerRequestKey`
  - `failureClass`
  - `providerReasonCode`
  - `providerHttpStatus`
  - `providerCode`
  - `providerSubcode`
  - `providerTraceId`
  - `retryAfterSeconds`

The runtime must not persist the destination phone number again inside `meta`, raw canonical message text, bearer tokens, or raw provider response payloads.

## Contract Alignment Notes

PR1 contract types may not be merged into this branch yet. To avoid blocking operational storage:

- `triggerSource` is stored as `String` in PR2 (instead of a Prisma enum)
- `notificationType` is stored as `String` in PR2 (instead of a Prisma taxonomy enum)

These fields are semantically aligned with the PR1 contracts and can be enumized later without changing the run/delivery table split.

## Operational Reporting Across PR2 + PR3

PR2 alone is not enough to answer notification eligibility questions. Operational reporting depends on combining PR2 run/delivery persistence with PR3 contact/consent persistence:

- Runtime compatibility gate today: `User.phone IS NOT NULL` and `User.whatsappOptIn = true`
- `User.whatsappOptIn` is currently mirrored from `NotificationPreference(notificationKind="weekly_digest").enabled` in the settings PATCH flow (PR299 contract)
- Canonical settings source of truth is `NotificationPreference`; scheduler/runtime migration to read it directly is still pending
- Should receive but failed: requires PR2 `NotificationDelivery` status analysis (for example `FAILED` or `SKIPPED`)

The recurring scheduler may populate `User.phone` from Clerk before runtime when a valid Clerk phone exists, but runtime policy still decides the final send eligibility.

This separation is intentional: PR2 tracks what the notification system attempted, while PR3 tracks whether the user is contactable and opted in for WhatsApp.

## Read Model Usage for Admin Monitoring

`GET /api/admin/notifications/weekly-digest/trigger` is the current read-only monitoring surface for weekly digest operations.

- Run rows are filtered in `NotificationRun` with `notificationType=weekly_digest`, optional `periodKey`, optional run statuses, and limit/offset pagination.
- Delivery and outcome filters are evaluated via relational predicates on `NotificationDelivery` so the route layer does not carry Prisma query details.
- The API returns each run together with related deliveries and a derived operational outcome for troubleshooting.

Derived outcome precedence used by the read model:

- `failed` when `NotificationRun.status=FAILED` or any related `NotificationDelivery.status=FAILED`
- `sent` when no failure condition applies and any related delivery is `SENT`
- `queued` when no failure or sent condition applies and any related delivery is `QUEUED`
- otherwise `blocked_or_skipped`
