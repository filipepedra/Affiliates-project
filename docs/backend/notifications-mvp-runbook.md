# Weekly Notifications MVP Runbook

## Purpose

This runbook explains how to operate, inspect, and debug the current weekly notifications MVP end to end without reverse engineering the code.

The MVP covers one notification family:

- `weekly_digest`

The relevant adapters are:

- runtime orchestrator: `src/lib/notifications/orchestrators/run-weekly-digest.ts`
- manual trigger control plane: `src/app/api/admin/notifications/weekly-digest/trigger/route.ts`
- scheduler control plane: `src/inngest/functions/weekly-digest-scheduler.ts`
- delivery adapter: `src/lib/notifications/delivery/whatsapp`
- interaction webhook: `src/app/api/webhooks/whatsapp/meta/route.ts`
- interaction worker: `src/inngest/functions/whatsapp-interaction.ts`
- settings surface: `GET/PATCH /api/settings/notifications`

## Architecture View

The system is intentionally split into core plus adapters:

- Core runtime owns snapshot building, candidate generation, phone resolution, policy evaluation, payload rendering, run or delivery persistence, and delivery outcome handling.
- Manual trigger owns auth, request validation, period selection, and sanitized response shaping.
- Scheduler owns cron timing, audience selection, concurrency, and retries.
- WhatsApp delivery owns Meta transport formatting and normalized provider outcomes only.
- Settings own user opt-in and contact inputs; they do not decide delivery outcomes.

## Canonical Observability Taxonomy

Every layer should reuse the same stage names where applicable.

Runtime stages:

- `create_run`
- `build_snapshot`
- `generate_candidates`
- `skip_no_signal`
- `resolve_phone`
- `evaluate_policy`
- `skip_policy_blocked`
- `create_pending_delivery`
- `render_payloads`
- `skip_dry_run`
- `send_delivery`
- `mark_delivery_skipped`
- `mark_delivery_queued`
- `mark_delivery_sent`
- `mark_delivery_failed`
- `mark_run_completed`
- `mark_run_failed`

Scheduler stages:

- `batch_started`
- `audience_selected`
- `audience_prefiltered`
- `materialize_phone`
- `batch_completed`
- `batch_failed`
- `user_started`
- `user_attempt_started`
- `user_attempt_outcome`
- `user_attempt_failed`
- `user_terminal_failure`

Manual trigger stage:

- `manual_trigger`
- `config_preflight`
- `webhook_readiness_preflight` — emitted when `checkMetaWebhookSubscriptionReadiness` is called; `failure_class=webhook_readiness_unverifiable` when the token lacks `whatsapp_business_management` scope (HTTP 403)

Common operational fields:

- `notificationKind`
- `component`
- `trigger`
- `stage`
- `periodKey`
- `mode`
- `runRef`
- `idempotencyRef`
- `notificationRunRef`
- `notificationDeliveryRef`
- `userRef`
- `clerkUserRef`
- `outcome`
- `errorClass`
- `failureClass`
- `skipReason`

Rules:

- `userRef` must be opaque when user correlation is needed.
- Do not log phone numbers, payload text, raw transaction data, or raw provider bodies.

## Sentry Contract

Canonical tags:

- `feature=notifications-weekly-digest`
- `component=runtime|manual-trigger|scheduler|delivery-adapter|composer`
- `stage=<canonical stage>`
- `notification_kind=weekly_digest`
- `delivery_mode=real|simulated` when applicable

Expected Sentry usage:

- runtime unexpected failures: `captureException`
- scheduler heartbeat: `captureMessage` on `started`, `completed`, `failed`
- scheduler user terminal failures: warning-level `captureException`
- scheduler freshness lookup failures: warning-level `captureException`
- manual trigger route/runtime failures: `captureException`

## PostHog Contract

Server-side coarse-grained events:

- `notifications_weekly_digest_manual_trigger_requested`
- `notifications_weekly_digest_manual_trigger_completed`
- `notifications_weekly_digest_manual_trigger_failed`
- `notifications_weekly_digest_manual_monitoring_requested`
- `notifications_weekly_digest_manual_monitoring_completed`
- `notifications_weekly_digest_manual_monitoring_failed`
- `notifications_weekly_digest_scheduler_started`
- `notifications_weekly_digest_scheduler_completed`
- `notifications_weekly_digest_scheduler_failed`
- `notifications_weekly_digest_runtime_outcome_recorded`

Safe properties:

- `mode`
- `trigger`
- `stage`
- `outcome`
- `delivery_mode`
- `audience_size`
- `processed`
- `sent`
- `skipped`
- `failed`
- `has_provider_message_id`
- `failure_class`
- `error_class`
- `has_period_key_filter`
- `has_run_status_filter`
- `has_delivery_status_filter`
- `has_outcome_filter`
- `limit`
- `result_count`

Do not send:

- raw `userId`
- phone
- message content
- raw provider payloads
- raw transaction/category details

## Local Validation

Start the app:

```bash
npm run dev
```

If you want scheduler execution through Inngest locally, start the worker too:

```bash
npx inngest-cli@latest dev -u http://localhost:3000/api/inngest
```

## E2E Operational Automation (Step 1 + Step 3)

Single-command operator flow (local first, production second):

```bash
npm run notifications:execute-weekly-digest-e2e -- \
  --email paiva240@gmail.com \
  --target both \
  --meta-api-version v25.0 \
  --meta-phone-number-id <meta_phone_number_id> \
  --meta-access-token <meta_access_token> \
  --template-name <approved_template_name> \
  --production-base-url https://<your-production-host> \
  --production-admin-bearer-token <admin_auth_token>
```

Optional:

- `--week-ref YYYY-MM-DD` (defaults to the last complete week in `America/Sao_Paulo`)
- `--target local|production|both` (default `both`)
- `--production-admin-cookie <cookie_header_value>` (alternative to bearer token)
- `--production-user-id <id>` (explicit override if production user id differs from local)

Execution guarantees:

- Meta config preflight runs before any trigger.
- Eligibility is read-only (`weekly_digest` enabled in notification preferences and resolvable phone).
- If `target=both`, production is blocked when local fails.
- Local and production execute `dry_run` then `live`.
- Final verification requires operational evidence (`NotificationRun` + `NotificationDelivery`) and `providerMessageId` for accepted live deliveries.
- Interactive follow-up verification also uses `NotificationInteractionReceipt` dedupe evidence (`userId + periodKey + actionKey`).

### E2E Failure Matrix

| Failure                                 | How it appears                                                                                    | Action                                                            |
| --------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| invalid/missing Meta config             | `weekly_digest_e2e_error[PREFLIGHT_CONFIG_INVALID]`                                               | Fix the 4 required vars and rerun                                 |
| user not eligible                       | `weekly_digest_e2e_error[USER_NOT_ELIGIBLE]`                                                      | Ensure `weekly_digest` is enabled and a valid phone is resolvable |
| dedupe live blocked                     | `weekly_digest_e2e_error[DEDUPE_LIVE_BLOCKED]`                                                    | Rerun with another valid closed week via `--week-ref`             |
| provider rejection or live failure      | `weekly_digest_e2e_error[LOCAL_LIVE_FAILED]` or `weekly_digest_e2e_error[PRODUCTION_LIVE_FAILED]` | Inspect runtime reason codes and provider metadata                |
| missing production auth/project context | `weekly_digest_e2e_error[PRODUCTION_ENV_UPSERT_FAILED]` with Vercel login/link hints              | Run `vercel login` and `vercel link`, then rerun                  |

### Template Rejection (`template_request_rejected` / provider code `132018`)

When `POST /api/settings/notifications/weekly-analysis` fails with `errorCode=MANUAL_TRIGGER_TEMPLATE_REJECTED`, the UI now returns a safe actionable message that includes provider code and `Ref: <correlationId>`.

Operator flow:

1. Copy the `Ref` shown in UI.
2. Search app logs and Sentry using that correlation id.
3. Confirm the structured route failure event `weekly_analysis_manual_test_failed` contains:
   - `correlationId`
   - `errorCode=MANUAL_TRIGGER_TEMPLATE_REJECTED`
   - `runtimeStage`
   - provider-safe fields (`providerReasonCode`, `providerHttpStatus`, `providerCode`, `providerTraceId`)
4. Validate Meta template configuration:
   - template language is `pt_BR`
   - component and placeholder count/order match the payload renderer contract
   - button payload/action compatibility is valid for the approved template version
5. Re-run the button after the existing 60s cooldown.

Expected behavior after this fix:

- each valid click creates a fresh runtime key (`<canonicalPeriodKey>:manualretry:<runId>`)
- idempotency does not collide with a prior manual click in the same week
- delivery can proceed if provider accepts the request

### Configuration Missing (`configuration_missing`)

When `POST /api/settings/notifications/weekly-analysis` fails with `errorCode=MANUAL_TRIGGER_CONFIGURATION_MISSING`, the route returns HTTP `503` and a PT-BR actionable message with `Ref: <correlationId>`.

Operational behavior:

- route preflight validates WhatsApp provider config before runtime execution
- in production, preflight also requires `WHATSAPP_META_WEBHOOK_VERIFY_TOKEN` and `WHATSAPP_META_APP_SECRET` so follow-up click handling is not greenlit without webhook readiness
- missing or invalid config emits one structured event: `weekly_analysis_manual_trigger_config_preflight_failed`
- Sentry captures the failure with `feature=notifications-weekly-digest`, `component=manual-trigger`, `stage=config_preflight`, `failure_class=config_error`
- diagnostics are safe and non-secret: missing/invalid key names only, plus base-url format status

## Operational Sequence (Meta Setup to Rollback)

Use this sequence for MVP operation in production-like environments: validate one user manually first, then enable/keep scheduler.

1. Meta setup from zero
   - Create a Meta app and enable the WhatsApp product.
   - Provision or connect a WhatsApp sender number and collect:
     - `WHATSAPP_META_PHONE_NUMBER_ID`
     - `WHATSAPP_META_WABA_ID`
     - `WHATSAPP_META_ACCESS_TOKEN`
   - Create and approve the weekly digest template in `pt_BR` and set `WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME`.
   - Define `WHATSAPP_META_API_VERSION` in `v<digits>.<digits>` format (for example, `v23.0`).

2. Technical preflight

- Configure all WhatsApp env vars from `.env.sample` in the runtime environment:
  - `WHATSAPP_META_API_BASE_URL` (default `https://graph.facebook.com`)
  - `WHATSAPP_META_API_VERSION`
  - `WHATSAPP_META_PHONE_NUMBER_ID`
  - `WHATSAPP_META_WABA_ID` (required only for webhook readiness check; missing or non-numeric causes readiness to return unverifiable and the trigger proceeds)
  - `WHATSAPP_META_ACCESS_TOKEN`
  - `WHATSAPP_META_WEBHOOK_VERIFY_TOKEN`
  - `WHATSAPP_META_APP_SECRET`
  - `WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME`
  - `WHATSAPP_META_REQUEST_TIMEOUT_MS` (default `10000`)
  - `WHATSAPP_WEBHOOK_READINESS_CACHE_TTL_MS` (default `300000`)
- Format constraints for the weekly-analysis path:
  - `WHATSAPP_META_API_VERSION` must match `v<digits>.<digits>` (regex: `^v\\d+\\.\\d+$`; example: `v23.0`)
  - `WHATSAPP_META_PHONE_NUMBER_ID` must be digits only
  - `WHATSAPP_META_API_BASE_URL` must be HTTPS on `graph.facebook.com`, without credentials or custom path
  - `WHATSAPP_META_ACCESS_TOKEN` must be non-empty
  - `WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME` must be the approved quick-reply template v3
- Keep scheduler enabled with `INNGEST_DISABLE_WEEKLY_DIGEST=false` (it is disabled only when value is exactly `true`).
- Confirm target user eligibility in DB (preference plus resolvable phone):
  - `NotificationPreference.notificationKind = "weekly_digest"` with `enabled = true`
  - `phone` present in E.164 or resolvable via Clerk fallback
- Confirm control-plane route is reachable in an authenticated admin session:
  - `POST /api/admin/notifications/weekly-digest/trigger`
  - `GET /api/admin/notifications/weekly-digest/trigger`

3. Dry run
   - Trigger `mode: "dry_run"` through `POST /api/admin/notifications/weekly-digest/trigger`.
   - Minimum body:

```json
{
  "userId": "user_x",
  "mode": "dry_run",
  "weekRef": "2026-02-16"
}
```

Expected result: no real provider delivery, `runtimeOutcome="skipped"`, and `reasonCodes` containing `DRY_RUN`.

4. Live send
   - Trigger `mode: "live"` with the same user and canonical week.
   - Expected result: `runtimeOutcome="queued"` when Meta accepts delivery and `delivery.providerMessageId` populated.
   - If `reasonCodes` includes `DELIVERY_ALREADY_EXISTS_FOR_PERIOD`, runtime dedupe blocked a duplicate send for that week.

5. Monitoring
   - Query `GET /api/admin/notifications/weekly-digest/trigger` for run and delivery states.
   - Confirm at least one `NotificationRun` and one `NotificationDelivery` for the target period.
   - Evaluate outcomes via derived status:
     - `queued` for provider acceptance
     - `failed` for runtime/provider failure
     - `blocked_or_skipped` for policy/dry-run outcomes

6. Rollback or disable controls
   - Disable automatic scheduler executions by setting `INNGEST_DISABLE_WEEKLY_DIGEST=true`.
   - Keep manual operations in `dry_run` while investigating incidents.
   - If needed, rotate/revoke Meta credentials (`WHATSAPP_META_ACCESS_TOKEN`) and pause template sends on provider side.

## Manual Trigger

Endpoint:

- `POST /api/admin/notifications/weekly-digest/trigger`
- `GET /api/admin/notifications/weekly-digest/trigger`

Minimum dry run example:

```json
{
  "userId": "user_x",
  "mode": "dry_run",
  "weekRef": "2026-02-16"
}
```

Behavior:

- `dry_run` renders payloads and persists the operational trail without calling the real provider
- `live` uses the canonical week key as runtime dedupe
- `dry_run` isolates dedupe with `${canonicalPeriodKey}:dryrun:${runId}`

How to read outcomes:

- `skipped` + `DRY_RUN`: preview path succeeded without transport
- `skipped` + policy reasons: runtime blocked transport
- `queued`: provider accepted the request and returned a provider id
- `sent`: simulated non-production scheduler path or future direct-sent transports
- `failed`: unexpected runtime or provider failure
- `skipped` + `no_weekly_transactions_in_period`: sem entradas/saídas no período; para análise manual, a resposta inclui `analysisSummary` com mensagem explícita ao usuário

## Temporary Production Test Button

For production validation without changing the scheduled cron path, the Notifications settings screen now exposes a temporary button below `Canais de Notificação`:

- label: `Receber Análise Semanal`
- route: `POST /api/settings/notifications/weekly-analysis`
- auth: current Clerk user session
- scope: all authenticated users, not admin-only

Behavior:

- resolves the current user in the database
- finds the latest complete week with movement, or falls back to the most recent complete week when no movement exists
- reuses the weekly digest snapshot and payload pipeline
- sends the first WhatsApp template with the quick reply `Ver análise`
- persists the normal `NotificationRun` / `NotificationDelivery` trail
- persists a Clerk-resolved phone to `User.phone` with `phoneSource=CLERK` after a successful manual send when the user did not already have a stored phone
- pre-generates the second-message text after a successful manual send; failures are logged/captured with `stage=manual_followup_pre_generation` and do not fail the first template send
  - writes `NotificationRun.meta.preGeneratedFollowupText`
  - writes `NotificationRun.meta.preGeneratedFollowupGenerationMode`
  - writes optional `NotificationRun.meta.preGeneratedFollowupFallbackReason`
  - writes `NotificationRun.meta.preGeneratedAt`
  - emits `manual_followup_pre_generation_completed` on success
  - emits `manual_followup_pre_generation_failed` and captures Sentry on failure
- emits `weekly_analysis_manual_clerk_phone_persisted` when a Clerk-resolved phone is persisted after the first successful manual send
- encodes the selected week inside the quick reply payload so the inbound webhook can route the confirmation to the correct analysis week
- always returns `correlationId` in the response body; failures return a stable `errorCode` (`NOT_PRODUCTION`, `UNAUTHORIZED`, `USER_NOT_FOUND`, `RATE_LIMITED`, `MANUAL_TRIGGER_CONFIGURATION_MISSING`, `MANUAL_TRIGGER_WEBHOOK_NOT_READY`, `MANUAL_TRIGGER_TEMPLATE_REJECTED`, `MANUAL_TRIGGER_PROVIDER_ERROR`, `MANUAL_TRIGGER_CONFLICT`, `MANUAL_TRIGGER_FAILED`)
- webhook readiness pre-flight calls `GET /{wabaId}/subscribed_apps` (requires `whatsapp_business_management` scope). When the call returns HTTP 401/403 the route logs `weekly_analysis_webhook_readiness_unverifiable` as a `console.warn` and a Sentry warning (`failure_class=webhook_readiness_unverifiable`) and proceeds — it treats a scope-permission error as "readiness unverifiable, not readiness absent". Any other non-OK status (5xx, network failure) or a confirmed missing/absent subscription still blocks with `MANUAL_TRIGGER_WEBHOOK_NOT_READY`.
- the in-process 60s cooldown is best-effort for the current serverless instance topology; the idempotency key is NOT a durable anti-collision boundary for this route — `buildWeeklyAnalysisRuntimePeriodKey` salts it with a unique runId per click, so the P2002 guard does not prevent re-sends for the same canonical week
- policy evaluation for this route uses `evaluateManualWeeklyAnalysisPolicy` (phone resolution + WhatsApp consent only). The following cron-level policy checks are intentionally bypassed: `SNAPSHOT_DATA_INSUFFICIENT`, `DELIVERY_ALREADY_EXISTS_FOR_PERIOD`, `EQUIVALENT_DELIVERY_ALREADY_SENT_IN_WINDOW`. The first message uses the real AI renderer (same as the scheduler) with deterministic fallback on timeout/provider/schema/guard failures

Inbound transition:

- `GET /api/webhooks/whatsapp/meta` is the Meta challenge endpoint
- `POST /api/webhooks/whatsapp/meta` verifies `X-Hub-Signature-256` and enqueues the follow-up worker
  - extraction accepts both `interactive.button_reply.id` and `button.payload`
  - provider context lookup is preferred; when notification integrity checks pass (`notificationType=weekly_digest` + compatible period key), the interaction is accepted even if the normalized destination differs from inbound `phoneE164`
  - phone mismatch is emitted as non-blocking diagnostics (`providerContextPhoneMismatch=true` in receipt meta and warning telemetry), not as a routing gate
  - provider context integrity rejections are classified as `missing_notification_run`, `notification_type_mismatch`, or `period_key_mismatch`, then fallback resolution continues by phone/runtime context
  - enqueue event includes normalized `phoneE164` and optional `extractedMessageType` (`interactive` | `button`)
  - `phoneE164` is treated as operational routing data in `NotificationInteractionReceipt.meta` and the Inngest event payload; do not copy it into analytics events, free-form logs, or shared debug output
  - `NotificationInteractionReceipt.periodKey` uses the resolved runtime period key. Scheduled runs use the canonical week key, while manual retry runs use `YYYY-MM-DD:manualretry:<runId>` so an older sent receipt for the same canonical week does not block a new manual test message.
  - dedupe ignores return optional `ignoreReason` (`already_sent_for_period`, `already_pending`, `already_processing_recent`)
  - stale `PROCESSING` receipts are recovered to `PENDING` when age exceeds `PROCESSING_STALE_THRESHOLD_SEC` (default `300s`)
- `POST /api/admin/notifications/weekly-analysis/webhook-replay` enables non-production admin replay of raw Meta payloads using the same shared ingest/dedupe/queue path
- `GET /api/admin/notifications/weekly-analysis/webhook-readiness` is production-only and admin-only; it returns safe readiness diagnostics:
  - secrets state (missing/invalid key names only, never secret values)
  - webhook subscription readiness from Graph API `/{phone_number_id}/subscribed_apps`
  - latest webhook-origin `NotificationInteractionReceipt.receivedAt` for recent ingress evidence
- the worker sends the second WhatsApp message as a text reply after the user taps `Ver análise`
- follow-up composition is AI-first (Gemini structured JSON via canonical composer) with deterministic fallback on timeout/provider/schema/guard failures
- follow-up composition uses a deterministic case classifier (A–E) before AI generation: the classifier identifies the user's financial scenario (no transactions, category anomaly, high/low/normal total) using a monthly historical baseline (last completed month ÷ 4), then passes a structured context to Gemini so the message is always scenario-aware
- follow-up style contract: pt-BR, friendly/empathetic, non-judgmental, concise/actionable; always positive; values in absolute BRL (never percentages); emoji max 1–2 when natural
- hard output constraints: summary narrative ≤ 150 words, exactly 1 highlight (the most actionable sentence), no CTA

Operational expectations:

- movement week: `runtimeOutcome="queued"` or `sent` depending on the provider transport path
- no movement week: the first message still goes out and explains that there were no movements in the period
- accepted live sends should expose a non-null `providerMessageId`
- the follow-up receipt is deduped by `userId + periodKey + actionKey` and duplicate webhook deliveries should not resend the second message
- the button is temporary and should be removed after validation

### Read-Only Monitoring Query (GET)

The same route exposes an admin-only read model for operational troubleshooting.

Query params:

- `periodKey` (optional, exact match)
- `runStatus` (optional list from `NotificationRunStatus`)
- `deliveryStatus` (optional list from `NotificationDeliveryStatus`)
- `outcome` (optional list from `blocked_or_skipped | queued | sent | failed`)
- `limit` (optional, default `50`, min `1`, max `200`)
- `offset` (optional, default `0`)

Example requests:

```bash
GET /api/admin/notifications/weekly-digest/trigger?limit=20&offset=0
GET /api/admin/notifications/weekly-digest/trigger?periodKey=2026-02-16&outcome=queued
GET /api/admin/notifications/weekly-digest/trigger?runStatus=FAILED&deliveryStatus=FAILED
```

Response shape:

- `success`
- `data[]` with `run`, `deliveries[]`, and derived `outcome`
- `count` (total rows matching filters)
- `pagination` (`limit`, `offset`)

Derived `outcome` precedence:

- `failed` when `run.status=FAILED` or any delivery has `status=FAILED`
- `sent` when no failure condition applies and any delivery has `status=SENT`
- `queued` when no failure or sent condition applies and any delivery has `status=QUEUED`
- otherwise `blocked_or_skipped`

## Candidate and Composer Quality Gates

- Weekly digest candidate generation uses a conservative `skip_no_signal` rule: tiny values below the meaningful threshold are treated as insufficient signal.
- Candidate suppression reasons remain canonical (for example, `no_meaningful_weekly_signal`) and are the source of truth for no-signal skips.
- Composer output remains channel-agnostic and must stay in `pt-BR`.
- If AI output fails validation (schema, numeric guard, channel instruction guard, timeout/provider failures), the composer falls back to deterministic templates from normalized facts.
- Deterministic fallback copy must not rely on free-form model text and should remain byte-stable for fixed inputs.
- Weekly-analysis follow-up uses a two-step pipeline: (1) deterministic case classifier (`classifyWeeklySnapshotCase`) identifies case A–E from a monthly historical baseline; (2) Gemini generates a scenario-aware narrative. The classifier runs once per run (baseline fetched once regardless of candidate count).
- Case priority order: A (no transactions) → B (category anomaly ≥ 200 % baseline) → C (total ≥ 150 %) → D (total ≤ 50 %) → E (normal). Thresholds are configurable via `WEEKLY_CASE_THRESHOLDS` constants.
- Cold-start (no monthly history): falls back to previous-week data as proxy (`hasHistoricalBaseline=false`). If no previous week either, classifies as Case E.
- Monthly baseline fetch failure is non-fatal: logged as `warn` and cold-start is used; never blocks message delivery.
- Weekly-analysis follow-up logs one structured composition event with:
  - `generationMode=ai|fallback`
  - `fallbackReason` when fallback is used
  - `charCount`
  - `highlightCount`
  - hashed refs only (`userRef`, `periodRef`, `receiptRef`, `sourceMessageRef`)
- Weekly-analysis follow-up Sentry fallback signal:
  - `feature=notifications-weekly-digest`
  - `component=control-plane`
  - `stage=webhook_followup_ai_generation`
  - `failure_class` mapped from fallback reason (`timeout`, `provider_error`, `schema_invalid`, `invalid_json`, `numeric_guard_failed`, `unknown`)
  - safe context only (`userRef`, `periodKey`, `receiptRef`, `fallbackReason`)

## Scheduler

Current schedule:

- cron: `0 4 * * 1` UTC
- local meaning: Monday 01:00 in `America/Sao_Paulo`

Audience selection:

- users with persisted notification signals (`User.phone` or `User.whatsappOptIn = true`)
- scheduler query runtime still uses `User.whatsappOptIn` as the consent gate (mirrored from `NotificationPreference.weekly_digest.enabled` by settings PATCH)
- `NotificationPreference` is already the canonical settings contract, but scheduler audience SQL has not been migrated to query that table directly yet
- if a selected user has no persisted phone but Clerk returns a valid phone, the scheduler writes `User.phone` and `User.phoneSource = CLERK` before handing the user to runtime
- users that still lack a usable phone after Clerk lookup are excluded before runtime
- user-level freshness gate based on the newest `Account.lastTransactionSync` or `CreditCard.lastTransactionSync`
- stale users are skipped before `runWeeklyDigestForUser(...)` runs

Delivery mode:

- production: `real`
- local/dev/preview: `simulated`

Counters in the batch summary:

- `processed`
- `sent`
- `skipped`
- `failed`

Note:

- scheduler `sent` aggregates runtime outcomes `queued` and `sent`
- scheduler `skipped` includes runtime skips and preflight freshness skips with `skipReason=open_finance_data_stale`

## Settings and Delivery Relationship

`/api/settings/notifications` is the source for persisted notification contact and notification preference state. The runtime consumes those facts through phone resolution and policy evaluation; it does not let the manual trigger or scheduler override them.

The recurring scheduler may materialize a valid Clerk phone into `User.phone` before runtime, but runtime policy remains the final eligibility check.

`GET /api/settings/notifications` is read-only and does not materialize Clerk phone into `User.phone`.

If `NotificationPreference` relation reads fail because of production schema drift (missing table/column), `GET /api/settings/notifications` degrades gracefully:

- retries with a legacy-safe user query without relation include
- computes `weekly_digest.enabled` from `User.whatsappOptIn`
- returns `200` so `/notifications` can still render
- emits structured diagnostics (`notification_settings_get_failed`) with `failureClass=schema_drift`, hashed refs, and Prisma code (when available)

WhatsApp delivery status semantics for the MVP:

- `PENDING`: delivery row created before transport
- `QUEUED`: Meta accepted the request
- `SENT`: simulated scheduler mode or later reconciliation-driven state
- `SKIPPED`: dry run, no signal, or policy block
- `FAILED`: renderer, persistence, or provider failure

## Debug Checklist

If the settings-button trigger fails (`POST /api/settings/notifications/weekly-analysis`):

1. Check route log entries `weekly_analysis_manual_test_failed` and `weekly_analysis_manual_trigger_config_preflight_failed`.
2. Capture the `correlationId` returned to the client and use it to join API/UI reports with backend logs/Sentry.
3. Inspect the Sentry event for `component=manual-trigger` and `stage=manual-trigger` or `stage=config_preflight`.
4. Confirm the response `errorCode` (`NOT_PRODUCTION`, `UNAUTHORIZED`, `USER_NOT_FOUND`, `RATE_LIMITED`, `MANUAL_TRIGGER_CONFIGURATION_MISSING`, `MANUAL_TRIGGER_WEBHOOK_NOT_READY`, `MANUAL_TRIGGER_TEMPLATE_REJECTED`, `MANUAL_TRIGGER_PROVIDER_ERROR`, `MANUAL_TRIGGER_CONFLICT`, `MANUAL_TRIGGER_FAILED`).
5. If `MANUAL_TRIGGER_CONFIGURATION_MISSING`, fix missing/invalid key names from safe diagnostics and validate `WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME` points to approved quick-reply v3. `WHATSAPP_META_WABA_ID` is NOT part of the mandatory config preflight — it is only required for the webhook readiness check (`GET /{wabaId}/subscribed_apps`). A missing or non-numeric WABA_ID causes the readiness check to return `configuration_missing`, which the route treats as unverifiable and proceeds (logging `weekly_analysis_webhook_readiness_unverifiable`).
6. If `MANUAL_TRIGGER_WEBHOOK_NOT_READY`, inspect `GET /api/admin/notifications/weekly-analysis/webhook-readiness` and confirm `checks.webhookSubscription.ready=true` before re-testing. If the access token only has `whatsapp_business_messaging` scope (not `whatsapp_business_management`), the `/{wabaId}/subscribed_apps` call returns 403 → `MANUAL_TRIGGER_WEBHOOK_NOT_READY` is **not** returned in this case; instead the route logs `weekly_analysis_webhook_readiness_unverifiable` and proceeds. To resolve: grant the System User token `whatsapp_business_management` permission in Meta Business Manager.
7. `WHATSAPP_META_API_BASE_URL` is optional: when omitted, it defaults to `https://graph.facebook.com` and therefore does not appear in `configMissingKeys` (only in `configInvalidKeys` when explicitly set to an invalid value).

If the admin trigger fails (`POST /api/admin/notifications/weekly-digest/trigger`):

1. Check route log entries `manual_weekly_digest_trigger_requested` and `manual_weekly_digest_trigger_failed`.
2. Inspect Sentry events for `component=manual-trigger` or `component=runtime`.
3. Confirm the stage tag matches the failing step.
4. Check whether the runtime returned sanitized identifiers (`notificationRunRef`, `notificationDeliveryRef`) for DB lookup.

Before production validation, run the schema health guard:

```bash
npm run notifications:check-settings-schema-health
```

Expected result: JSON with `"ok": true`. If false, run pending Prisma migrations before validating the settings page or weekly-analysis trigger.

If the scheduler behaves unexpectedly:

1. Check `batch_started`, `audience_selected`, and `audience_prefiltered`.
2. Confirm `delivery_mode` is the expected one for the environment.
3. Inspect `user_attempt_outcome` for `outcome=skipped` and `skipReason=open_finance_data_stale` when users are skipped by the freshness gate.
4. Inspect `user_attempt_failed` and `user_terminal_failure` events for retry exhaustion, terminal provider errors, or freshness lookup failures.
5. Compare batch summary counters against persisted `NotificationRun` and `NotificationDelivery` rows.

If delivery looks wrong:

1. Inspect `NotificationDelivery.status`.
2. Check `providerMessageId` presence.
3. Review normalized provider metadata in `NotificationDelivery.meta`.
4. Check whether the result is expected for `real` vs `simulated` mode.

If template v3 is delivered but no second follow-up arrives after `Ver análise`:

1. Capture the webhook `correlationId` and trace logs in this order: `webhook_received` -> `context_resolved` -> `event_enqueued` -> `followup_sent|followup_failed`.
   - extraction diagnostics: `weekly_analysis_quick_reply_extracted`.
   - missing Meta context diagnostics: `weekly_analysis_quick_reply_context_missing`.
   - dedupe diagnostics: `weekly_analysis_quick_reply_ignored` (only for `already_sent_for_period`, `already_pending`, `already_processing_recent`).
   - extraction ignores (`unsupported_or_missing_quick_reply`) are tracked via Sentry with `stage=webhook_quick_reply_extraction`.
2. Validate Meta interactive context linkage:
   - preferred path: inbound click payload includes `messages[0].context.id` (the outbound template wamid)
   - this wamid should map to `NotificationDelivery.providerMessageId` for the first message.
   - if Meta omits context id, the fallback path uses the normalized inbound phone and latest compatible period context.
3. Validate `NotificationInteractionReceipt` progression for the same click:
   - `PENDING` right after webhook receipt
   - `PROCESSING` when worker claims the receipt
   - terminal state `SENT` or `FAILED` after worker execution.
4. Confirm receipt references are populated (`notificationRunId`, `notificationDeliveryId`) and match the resolved runtime period for that outbound message. For manual retry runs, the receipt `periodKey` should be the `:manualretry:` runtime key, while `actionKey` and `meta.canonicalPeriodKey` keep the canonical week.
5. If canonical week is `YYYY-MM-DD` and runtime key is `YYYY-MM-DD:manualretry:<runId>`, treat it as expected compatibility:
   - webhook context resolution first tries wamid linkage
   - period fallback accepts both canonical and `:manualretry:` runtime variants for the same user.
6. If `contextResolutionPath=phone_fallback`, the webhook could not deterministically resolve the outbound wamid or matching period context and used the latest compatible weekly-digest run for that phone/user as a recovery path.
   - this path should be rare
   - validate user/phone ownership and period attribution before manual replay actions.
7. Use only hashed refs/handles in shared diagnostics; never expose raw tokens or secrets.

## Retryable vs Terminal Failures

Treat as usually retryable:

- provider timeout
- provider `429`
- provider `5xx`
- transient network failures

Treat as usually terminal:

- invalid or missing provider config
- unsupported locale or payload shape
- provider auth/configuration rejection
- explicit policy block
- missing phone/opt-in facts after resolution

The source of truth for retryability is the normalized provider failure class stored by the runtime.
