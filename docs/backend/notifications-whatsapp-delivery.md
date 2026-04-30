# Notifications WhatsApp Delivery (Meta Cloud API)

## Overview

This document describes the first concrete WhatsApp delivery adapter for notifications, implemented in `src/lib/notifications/delivery/whatsapp`. The adapter is intentionally thin: it formats canonical `NotificationPayload[]` into one Meta Cloud API template request, classifies provider outcomes, and returns typed transport results to the runtime. Persistence remains owned by `runWeeklyDigestForUser(...)`, so the adapter never writes to Prisma directly. The current MVP is template-only, uses one configured weekly digest template, and maps `content.cta` into a quick-reply button when present.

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
  - Used by the Meta messages endpoint path `/{phone_number_id}/messages`
- `WHATSAPP_META_WABA_ID`
  - Optional for message sending; required only for webhook readiness verification
  - Must be digits-only (numeric WABA identifier) when provided
  - NOT part of the mandatory config preflight for `POST /api/settings/notifications/weekly-analysis`; a missing or non-numeric value causes `checkMetaWebhookSubscriptionReadiness` to return `configuration_missing`, which the route treats as unverifiable and proceeds (logs `weekly_analysis_webhook_readiness_unverifiable`)
  - Used by Graph API readiness path `/{waba_id}/subscribed_apps` to verify webhook subscription; requires `whatsapp_business_management` scope on the access token. When the call returns HTTP 401/403 (scope permission error) the route proceeds with a warning instead of blocking
- `WHATSAPP_META_ACCESS_TOKEN`
  - Required
- `WHATSAPP_META_WEBHOOK_VERIFY_TOKEN`
  - Required for `GET /api/webhooks/whatsapp/meta` verification
  - Required in production preflight for `POST /api/settings/notifications/weekly-analysis`
- `WHATSAPP_META_APP_SECRET`
  - Required for `POST /api/webhooks/whatsapp/meta` signature verification
  - Required in production preflight for `POST /api/settings/notifications/weekly-analysis`
  - **Operational note:** If missing, the webhook returns 401 (not 500) with `failure_class=configuration_missing`. Meta stops retrying on 401 and alerts operators, preventing the silent delivery-status and click-event loss that occurs when 500 causes indefinite retries and eventual subscription suspension
- `WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME`
  - Required
- `WHATSAPP_META_REQUEST_TIMEOUT_MS`
  - Optional
  - Defaults to `10000`
- `WHATSAPP_WEBHOOK_READINESS_CACHE_TTL_MS`
  - Optional
  - Defaults to `300000`
  - Caches webhook subscription readiness checks for repeated manual trigger calls
- `PROCESSING_STALE_THRESHOLD_SEC`
  - Optional
  - Defaults to `300`
  - Used by the webhook dedupe guard to recover stale `PROCESSING` receipts

If any required value is missing, the adapter throws a terminal `NotificationDeliverySendError` with a sanitized configuration message.

## Operational Sequence (Zero to Live)

This is the recommended order to operate the Meta transport for weekly digest in MVP.

1. Meta setup from zero
   - Create/configure the Meta app + WhatsApp product.
   - Provision the sender and collect `WHATSAPP_META_PHONE_NUMBER_ID` and `WHATSAPP_META_ACCESS_TOKEN`.
   - Approve the weekly digest template in `pt_BR` and configure `WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME`.

2. Technical preflight
   - Configure all `WHATSAPP_META_*` values and `WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME` in the server environment.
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

## Template Mapping

The current sender supports exactly one payload and one approved weekly digest template.

- `payloads.length !== 1` is rejected as a terminal adapter error
- The only mapped locale today is `pt-BR`, which becomes Meta language code `pt_BR`
- Unsupported locales are rejected as terminal adapter errors
- `content.cta` is mapped to a quick-reply button when present

## Inbound Webhook and Follow-Up Transition

The interactive follow-up path uses the Meta webhook endpoint in `src/app/api/webhooks/whatsapp/meta`:

- `GET /api/webhooks/whatsapp/meta`
  - Validates the `hub.verify_token` challenge
  - Returns `hub.challenge` when the token matches
- `POST /api/webhooks/whatsapp/meta`
  - Emits `whatsapp_meta_webhook_request_received` before payload processing
  - Verifies `X-Hub-Signature-256` with `WHATSAPP_META_APP_SECRET`
  - Emits `whatsapp_meta_webhook_signature_invalid` when signature validation fails
  - Accepts quick reply clicks from both payload shapes:
    - `messages[].type = "interactive"` with `interactive.button_reply.id`
    - `messages[].type = "button"` with `button.payload`
  - Ignores unsupported/non-quick-reply payloads with `200`
  - Emits `weekly_analysis_quick_reply_extracted` for extraction diagnostics
  - Emits `weekly_analysis_quick_reply_ignored` only for dedupe ignores (`already_sent_for_period`, `already_pending`, `already_processing_recent`)
  - Tracks extraction ignores (`unsupported_or_missing_quick_reply`) via Sentry (`stage=webhook_quick_reply_extraction`)
  - Returns optional `ignoreReason` on dedupe ignores (`already_sent_for_period`, `already_pending`, `already_processing_recent`)
  - Recovers stale `PROCESSING` receipts (age above `PROCESSING_STALE_THRESHOLD_SEC`) by reactivating them to `PENDING` before re-enqueue
  - Prefers provider context resolution from `messages[].context.id`; when integrity checks pass (`weekly_digest` + compatible period key), it accepts this path even if normalized destination and inbound phone do not match
  - Treats phone mismatch as a non-blocking operational signal (`providerContextPhoneMismatch`), not as a hard rejection
  - Records provider-context integrity rejection reasons (`missing_notification_run`, `notification_type_mismatch`, `period_key_mismatch`) and continues fallback resolution
  - Emits `weekly_analysis_quick_reply_context_missing` when Meta omits `messages[].context.id`; diagnostics use only safe correlation ids and hashed refs/handles
  - Enqueues `notifications/whatsapp.interaction.received` for the approved quick reply
    - Includes optional `extractedMessageType` (`interactive` or `button`) for tracing
    - Includes normalized `phoneE164` so the worker can send the follow-up even when `User.phone` was not previously persisted
      - `phoneE164` is an explicit operational routing exception for this webhook/worker path; keep it out of analytics events, free-form logs, and shared debug output
  - Emits `whatsapp_meta_webhook_ingest_completed` with `ignored/success/statusesHandled`
  - Delegates to shared ingest logic (`weekly-analysis-interaction-ingest`) used by local replay as well
- `POST /api/admin/notifications/weekly-analysis/webhook-replay`
  - Local/preview-only operational replay endpoint (blocked in production)
  - Requires authenticated admin user
  - Reuses the exact same ingest/dedupe/enqueue path as the real Meta webhook
  - Persists replay source markers (`source=replay_local`, `ingestMode=replay_local`) for observability
- `GET /api/admin/notifications/weekly-analysis/webhook-readiness`
  - Production-only and admin-only readiness diagnostics endpoint
  - Combines secret preflight state and Graph API `/{waba_id}/subscribed_apps` verification
  - Reports the latest webhook-origin receipt from the last 7 days (`NotificationInteractionReceipt.receivedAt`) as ingress evidence

The quick reply payload uses the stable prefix `open_weekly_analysis` with the selected week key appended, for example `open_weekly_analysis:2026-04-13`. The Inngest worker then uses a pre-generated follow-up stored in `NotificationRun.meta.preGeneratedFollowupText` when available; otherwise it rebuilds the weekly analysis follow-up and sends the second WhatsApp message as a text reply. Manual pre-generation also records `preGeneratedFollowupGenerationMode`, optional `preGeneratedFollowupFallbackReason`, and `preGeneratedAt`.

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
- Optional button parameter for `content.cta.actionKey`
- `biz_opaque_callback_data = delivery.dedupeKey` as the provider correlation key

## Status Mapping

The adapter returns transport results to the runtime; the runtime owns persistence.

- `2xx` with a stable provider message id returns `status = "queued"`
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
