# Notifications WhatsApp Delivery (Meta Cloud API)

## Overview

This document describes the first concrete WhatsApp delivery adapter for notifications, implemented in `src/lib/notifications/delivery/whatsapp`. The adapter is intentionally thin: it formats canonical `NotificationPayload[]` into one Meta Cloud API template request, classifies provider outcomes, and returns typed transport results to the runtime. Persistence remains owned by `runWeeklyDigestForUser(...)`, so the adapter never writes to Prisma directly. The current flow sends a short template with a quick-reply button and signs the button payload so the inbound webhook can resume the weekly digest interaction.

## Diagram

```mermaid
flowchart LR
    RT["runWeeklyDigestForUser"] --> AD["MetaCloudDeliveryAdapter"]
    AD --> API["Meta Cloud API"]
    API --> AD
    AD --> RT
    RT --> DB["NotificationDelivery / NotificationRun"]
```

## Adapter Boundary

The adapter exists to keep transport concerns out of the core runtime while preserving the agent-first contract boundary.

In scope:

- Read server-side Meta configuration
- Validate the transport-specific preconditions for the current template sender
- Map one canonical `NotificationPayload` into a Meta template envelope
- Perform one HTTP `POST` attempt to `/{apiVersion}/{phoneNumberId}/messages`
- Normalize provider outcomes into a success result or a typed `NotificationDeliverySendError`

Out of scope:

- Choosing whether a notification should be sent
- Composing or rewriting message copy
- Persisting `NotificationRun` or `NotificationDelivery`
- Exposing manual trigger or scheduler entrypoints
- Webhook reconciliation for downstream `SENT` status

## Control Plane Boundary (Issue #294)

Manual triggering is handled by the admin control-plane route:

- `POST /api/admin/notifications/weekly-digest/trigger`

That route and its control-plane wiring module own authorization, request validation, period selection, dedupe mode selection (`dry_run` vs `live`), and sanitized response shaping.

The Meta Cloud delivery adapter remains transport-only and is called only by runtime orchestration. It must not take ownership of trigger contracts, policy decisions, idempotency strategy, or route-level error mapping.

The same rule applies to the scheduler and settings surfaces:

- the scheduler chooses audience, retries, and environment delivery mode
- settings own persisted contact and opt-in facts
- the delivery adapter only translates canonical payloads into provider requests and normalized provider outcomes

## Configuration

The adapter reads these server-side environment variables:

- `WHATSAPP_META_API_BASE_URL`
  - Optional
  - Defaults to `https://graph.facebook.com`
- `WHATSAPP_META_API_VERSION`
  - Required
  - The Graph API version must be configured explicitly; it is not hardcoded in code
- `WHATSAPP_META_PHONE_NUMBER_ID`
  - Required
- `WHATSAPP_META_ACCESS_TOKEN`
  - Required
- `WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME`
  - Required
- `WHATSAPP_META_WEBHOOK_VERIFY_TOKEN`
  - Required for the webhook handshake at `/api/webhooks/whatsapp/meta`
- `WHATSAPP_META_APP_SECRET`
  - Required for validating `X-Hub-Signature-256`
- `WHATSAPP_INTERACTION_SIGNING_SECRET`
  - Required
- `WHATSAPP_META_REQUEST_TIMEOUT_MS`
  - Optional
  - Defaults to `10000`

If any required value is missing, the adapter throws a terminal `NotificationDeliverySendError` with a sanitized configuration message.

## Operational Sequence (Zero to Live)

This is the recommended order to operate the Meta transport for weekly digest in MVP.

1. Meta setup from zero
   - Create/configure the Meta app + WhatsApp product.
   - Provision the sender and collect `WHATSAPP_META_PHONE_NUMBER_ID` and `WHATSAPP_META_ACCESS_TOKEN`.
   - Approve the weekly digest template in `pt_BR` and configure `WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME`.
   - Configure the webhook verify token and app secret for `/api/webhooks/whatsapp/meta`.

2. Technical preflight
   - Configure all `WHATSAPP_META_*` values, `WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME`, and `WHATSAPP_INTERACTION_SIGNING_SECRET` in the server environment.
   - Validate formats enforced by `src/lib/notifications/delivery/whatsapp/meta-cloud-config.ts`:
     - `WHATSAPP_META_API_VERSION` must match `vNN.N`
     - `WHATSAPP_META_PHONE_NUMBER_ID` must be digits only
     - `WHATSAPP_META_API_BASE_URL` must be HTTPS and Facebook host
   - Keep `INNGEST_DISABLE_WEEKLY_DIGEST=false` unless you intentionally want to stop scheduler sends.

3. Dry-run execution
   - Trigger `mode: "dry_run"` via `POST /api/admin/notifications/weekly-digest/trigger`.
   - Expect runtime preview and persisted operational trail, with no real Meta request.

4. Live execution
   - Trigger `mode: "live"` for the same target user and week.
   - Expected adapter acceptance signal: delivery persisted as `QUEUED` with `providerMessageId` present.

5. Monitoring
   - Inspect `GET /api/admin/notifications/weekly-digest/trigger` and confirm run + delivery status for the selected period.
   - Use `reasonCodes` to distinguish policy block, dry-run, dedupe, or provider/runtime failures.

6. Rollback or disable controls
   - Set `INNGEST_DISABLE_WEEKLY_DIGEST=true` to stop scheduled automatic sends.
   - Keep manual checks in `dry_run` while investigating.
   - Rotate/revoke `WHATSAPP_META_ACCESS_TOKEN` if credentials are compromised.

## Webhook Contract

`GET /api/webhooks/whatsapp/meta`

- Query params:
  - `hub.verify_token` must match `WHATSAPP_META_WEBHOOK_VERIFY_TOKEN`
  - `hub.challenge` is echoed back on success
- Response:
  - `200 text/plain` with the challenge body on success
  - `403` on verify token mismatch

`POST /api/webhooks/whatsapp/meta`

- Signature:
  - Requires `X-Hub-Signature-256: sha256=<hex-hmac>`
  - The HMAC is computed with `WHATSAPP_META_APP_SECRET` over the raw body
- Consumed event shape:
  - WhatsApp inbound event with `entry[].changes[].value.messages[].interactive.button_reply.payload`
  - Only quick-reply payloads are processed
- Behavior:
  - Invalid signature returns `403`
  - Malformed JSON returns `400`
  - Non-quick-reply events are ignored and return `200`
  - Valid quick-reply events are enqueued to `notifications/whatsapp.interaction.received`
  - Enqueue failure returns `500` so Meta can retry delivery
  - Successful enqueue returns `200` with a minimal success body

## Template Mapping

The current sender supports exactly one payload and one approved weekly digest template.

- `payloads.length !== 1` is rejected as a terminal adapter error
- The only mapped locale today is `pt-BR`, which becomes Meta language code `pt_BR`
- Unsupported locales are rejected as terminal adapter errors
- `content.cta` is ignored in the transport layer
- the quick-reply button payload is signed with the interaction secret and carries the user id, period key, action key, and expiration

The single body variable is rendered from canonical content only:

1. `content.title`
2. A blank line
3. `content.summary`
4. A blank line
5. Each `content.highlights[].text` on its own bullet line

The adapter preserves the original wording and only applies formatting for the template variable.

## Provider Request Shape

The Meta request uses:

- `messaging_product = "whatsapp"`
- `type = "template"`
- `to = delivery.destination`
- `template.name = WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME`
- `template.language.code = "pt_BR"` for the current locale mapping
- One body parameter containing the rendered canonical message
- One quick-reply button parameter containing the signed interaction payload
- `biz_opaque_callback_data = delivery.dedupeKey` as the provider correlation key

## Status Mapping

The adapter returns transport results to the runtime; the runtime owns persistence.

- `2xx` with a stable provider message id returns `status = "queued"`
- The webhook route validates and enqueues interaction processing in Inngest
- The Inngest interaction worker is responsible for dedupe and the follow-up text reply after the user clicks the quick-reply button
- The Meta adapter does not return `status = "sent"` in normal production flow
- `2xx` without a provider message id is treated as a terminal error because the acceptance is ambiguous
- `400`, `401`, `403`, `404`, and `422` are classified as terminal failures
- `408`, `429`, all `5xx`, timeouts, and network errors are classified as retryable failures
- The adapter performs one HTTP attempt per invocation and does not retry internally

Operationally, this means:

- `QUEUED` is the expected production acceptance state for the current Meta path
- `SENT` currently appears in simulated scheduler mode and should not be read as proof of a real Meta delivery
- downstream webhook reconciliation remains the future mechanism for provider-confirmed sent state

## Scheduler Simulation Mode (Non-Production)

The weekly scheduler adapter (`src/inngest/functions/weekly-digest-scheduler.ts`) runs with an env-aware sender strategy:

- production (`VERCEL_ENV=production`): real `MetaCloudDeliveryAdapter`
- non-production (local/dev/preview): simulated sender

The simulated sender is intentionally adapter-only and does not call external providers. It returns:

- `status = "sent"`
- deterministic fake `providerMessageId`
- `meta.simulated = true`

This keeps scheduler validation cheap and safe outside production while preserving full runtime persistence and state transitions (for example `NotificationDelivery.SENT`) with `dryRun=false`.

## Error Normalization

Expected provider failures throw `NotificationDeliverySendError`. The normalized payload keeps only safe operational fields:

- `provider`
- `failureClass`
- `reasonCode`
- `httpStatus`
- `providerCode`
- `providerSubcode`
- `providerTraceId`
- `retryAfterSeconds`

The runtime writes these normalized fields into `NotificationDelivery.meta` (together with `stage = "send_delivery"`) and keeps `NotificationDelivery.error` as a short sanitized string.

## Data Safety Rules

The adapter and runtime should store or log operational metadata only.

Do not persist or log:

- Destination phone numbers outside the existing `NotificationDelivery.destination` field
- Raw canonical message text
- Bearer tokens or configuration secrets
- Raw Meta response bodies

Safe metadata for persistence and logs includes provider name, provider message id, provider trace id, template name, language, HTTP status, retry classification, and the delivery dedupe key used as the provider request key.

For MVP observability, delivery-related Sentry or log records should also carry:

- `component=delivery-adapter` or `component=runtime`
- `stage=send_delivery` or the matching persistence stage
- `notification_kind=weekly_digest`
- `delivery_mode=real|simulated` when known

## Operational Persistence

`NotificationInteractionReceipt` stores one receipt per `userId + periodKey + actionKey`.

- The unique constraint on that triple is the dedupe guard for the click flow.
- `providerRef` stores a stable audit reference for the inbound webhook payload.
- If a duplicate receipt is detected, the follow-up message is not resent and the webhook returns the deduped path.
