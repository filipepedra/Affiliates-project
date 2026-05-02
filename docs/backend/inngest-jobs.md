## Overview

This document explains how Inngest categorization jobs are wired, which events drive the flow, and how fanout orchestration works. The pipeline is designed to stay within the 800s Fluid Compute limit by splitting work into small user-scoped chunks and processing them in parallel. It also maps where jobs are enqueued in the codebase and how to validate the behavior locally. This version includes timeout and retry tuning guidance for LLM calls, chunk budgets, and velocity-safe rollout controls.

## Diagram

```mermaid
flowchart TD
  A[Sync pipeline / API] -->|transaction/categorize.requested| B[Categorization Orchestrator]
  B --> C[Fetch uncategorized transactions]
  C -->|limit FANOUT_LIMIT| D[Split into chunks]
  D -->|transaction/categorize.chunk| E[Categorization Chunk Worker]
  E --> F[categorizeTransactionsBatch]
  F --> G[Update unified transactions]
  C -->|hasMore| H[Enqueue next page]
  H -->|transaction/categorize.requested| B
```

## Functions Registered in Inngest

Functions are registered in `src/app/api/inngest/route.ts`:

- **Categorization Orchestrator**  
  Fanout function. Listens to `transaction/categorize.requested` and orchestrates chunk creation.

- **Categorization Chunk Worker**  
  Worker function. Listens to `transaction/categorize.chunk` and processes each batch.

- **Open Finance Sync User**  
  User sync function (not detailed here) that triggers the initial event in some flows.

- **Daily Open Finance Sync**  
  Scheduled function with `cron: "0 7 * * *"` (UTC), enabled only in production registration or when `INNGEST_ENABLE_DAILY_SYNC=true` explicitly forces registration in a non-production deploy. It runs `markStaleSyncJobs()` and `enqueueDailyOpenFinanceSync()` to enqueue one `SyncJob` per user with authorized consent (`trigger=CRON`).

- **Daily Snapshot Rebuild**  
  Scheduled function with `cron: "30 7 * * *"` (UTC), enabled only in production registration or when `INNGEST_ENABLE_DAILY_SNAPSHOT=true` explicitly forces registration in a non-production deploy. It rebuilds persisted per-user financial snapshots; see `docs/backend/financial-snapshots.md` for the snapshot data contract and operational notes.

- **Weekly Digest Scheduler**  
  Scheduled function with `cron: "0 4 * * 1"` (UTC), enabled by default in all environments. It is disabled only when `INNGEST_DISABLE_WEEKLY_DIGEST=true`. The function computes the last closed Monday-Sunday period in `America/Sao_Paulo`, prefilters users from persisted notification signals, materializes a valid Clerk phone into `User.phone` when needed, checks the newest `Account.lastTransactionSync` / `CreditCard.lastTransactionSync` per user, and invokes `runWeeklyDigestForUser(...)` once per eligible user.

## Events and Triggers

Events used in the flow:

- `transaction/categorize.requested`  
  Entry event for the orchestrator. Triggered when a user has uncategorized transactions.

- `transaction/categorize.chunk`  
  Internal event emitted by the orchestrator with a subset of `transactionIds` for processing.

## Where the Initial Event Is Enqueued

`transaction/categorize.requested` is enqueued in two main places:

1. **Open Finance Sync Pipeline**  
   File: `src/open-finance/syncUserPipeline.ts`  
   Step: `categorization-enqueued`

2. **Unified Transactions Sync Endpoint**  
   File: `src/app/api/unified-transactions/sync/route.ts`  
   When `result.needsCategorization === true`

## Orchestration (Fanout)

The **Categorization Orchestrator** does:

1. Fetches uncategorized transactions (`category = null`, `isInvestment = false`, `sameHolder = false`, `isBillPayment = false`).
2. Orders by `transactionDateTime DESC` and `id DESC`.
3. Limits the fetch using `FANOUT_LIMIT`.
4. Splits into chunks using `CHUNK_SIZE`.
5. Enqueues one `transaction/categorize.chunk` event per chunk.
6. If it fetched exactly `FANOUT_LIMIT`, enqueues the next page with `cursorId`.

### Current Parameters (Orchestrator)

- `FANOUT_LIMIT = 200`
- `CHUNK_SIZE` is env-driven (`CATEGORIZATION_CHUNK_SIZE`, fallback `10`)
- Orchestrator concurrency: `limit: 1` per `userId`
- Scenario 3 profile: `CHUNK_SIZE = 10`

### Useful Orchestrator Logs

- `Fanout: found X uncategorized...`
- `Fanout: enqueued Y chunks (Z transactions)...`

## Chunk Processing

The **Categorization Chunk Worker** receives:

```ts
{
  userId: string,
  transactionIds: string[]
}
```

Flow:

1. Fetches only transactions for that chunk (avoids duplicate work).
2. Calls `categorizeTransactionsBatch(...)` with `timeBudgetMs`.
3. Updates categories in batch with `updateMany`.
4. Returns `remainingIds` for controlled retries (time budget leftovers and retryable LLM failures).
5. Logs chunk summary and retry metadata.

Retry contract for retryable LLM failures:

- Retryable failures no longer escape as uncaught chunk-level exceptions.
- The worker preserves successful categorizations from the same chunk.
- Only failed transaction IDs go through `remainingIds` + `handleChunkRetries`.
- If retries are exhausted, app logic finalizes the corresponding `SyncJob` as `ERROR` (`categorizationFailureReason=retries_exhausted`).
- If an unexpected chunk-worker exception escapes orchestration, the worker defensively finalizes `SyncJob` as `ERROR` with `categorizationFailureReason=chunk_worker_failed` before rethrowing.

Replay-safe recovery contract for escaped chunk-worker exceptions:

- Recovery step IDs are stable and versioned (no runtime interpolation):
  - `chunk-worker-recovery/count-remaining/v1`
  - `chunk-worker-recovery/finalize-error/v1`
- Idempotency boundary:
  - `count-remaining` is read-only and can replay safely.
  - `finalize-error` is idempotent for the same terminal failure reason via `finalizeSyncJobAsCategorizationError` guards (`step`, `syncRunId`, terminal status checks, and conditional `updateMany`).
- Error provenance:
  - The original chunk-worker error is always rethrown.
  - Recovery sub-step failures are captured as warning telemetry and must not replace the original error.

### Current Parameters (Worker)

- `TIME_BUDGET_MS` is env-driven (`CATEGORIZATION_TIME_BUDGET_MS`, fallback `540000`)
- Worker concurrency is env-driven (`CATEGORIZATION_WORKER_CONCURRENCY_LIMIT`, fallback `5`) and capped at `20`
- `CONCURRENT_LIMIT` is env-driven (`CATEGORIZATION_CONCURRENT_LIMIT`, fallback `4`) inside `categorizeTransactionsBatch`, capped at `20`
- Scenario 3 profile: `TIME_BUDGET_MS = 540000`, `CONCURRENT_LIMIT = 4`, `CATEGORIZATION_WORKER_CONCURRENCY_LIMIT = 5`

### Effective LLM Concurrency

- Each worker processes up to `CONCURRENT_LIMIT` LLM calls in parallel.
- With worker `limit = CATEGORIZATION_WORKER_CONCURRENCY_LIMIT`, the per-user ceiling is `worker limit * CONCURRENT_LIMIT`.
- `CHUNK_SIZE` controls batch size; real parallelism inside each chunk is controlled by `CONCURRENT_LIMIT`.

## Runtime Parameters (Categorization)

### Fanout / Orchestration (Inngest)

File: `src/inngest/functions/categorize-transactions.ts`

- `CHUNK_SIZE = parsePositiveIntEnv(CATEGORIZATION_CHUNK_SIZE, 10)` (chunk size per event)
- `TIME_BUDGET_MS = parsePositiveIntEnv(CATEGORIZATION_TIME_BUDGET_MS, 540000)` (chunk budget before reenqueue)
- `FANOUT_LIMIT = 200` (max transactions fetched per fanout page)
- `FANOUT_FETCH_LIMIT = FANOUT_LIMIT + 1` (extra record to detect next page)
- `MAX_FANOUT_PAGES = 10` (max fanout depth per execution)
- `MAX_CHUNK_RETRIES = 2` (remaining chunk retries)
- `retries: 3` on `categorize-uncategorized-transactions-fanout`
- `concurrency: { limit: 1, key: "event.data.userId" }` on fanout
- Chunk events are enqueued in a single batched `inngest.send([...])` per fanout page
- `retries: 3` on `categorize-uncategorized-transactions` (chunk worker)
- `concurrency: { limit: Math.min(parsePositiveIntEnv(CATEGORIZATION_WORKER_CONCURRENCY_LIMIT, 5), 20), key: "event.data.userId" }` on worker
- Retry backoff: `Math.min(30, 5 * 2 ** (retry - 1))` seconds
- Scenario 3 runtime profile: `CHUNK_SIZE=10`, `TIME_BUDGET_MS=540000`, `CONCURRENT_LIMIT=4`, `CATEGORIZATION_WORKER_CONCURRENCY_LIMIT=5`

### Environment Variables (Defaults)

- `CATEGORIZATION_CHUNK_SIZE=10`
- `CATEGORIZATION_TIME_BUDGET_MS=540000`
- `CATEGORIZATION_CONCURRENT_LIMIT=4`
- `CATEGORIZATION_WORKER_CONCURRENCY_LIMIT=5`
- If an environment explicitly sets `CATEGORIZATION_WORKER_CONCURRENCY_LIMIT` to `6` or higher, this fallback change does not apply; lower the deployed override to stay within the current plan limit.
- `CATEGORIZATION_HARD_TIMEOUT_MS=120000`
- `CATEGORIZATION_STRUCTURED_PARSE_RETRIES=1`
- `CATEGORIZATION_STRUCTURED_TOTAL_TIMEOUT_MS` default is computed as `HARD_TIMEOUT_MS * (STRUCTURED_PARSE_RETRIES + 1)`
- `OPEN_FINANCE_TOKEN_MANAGER_TTL_MS=3600000`

### Internal Categorization Batching

File: `src/lib/transactions/categorization/transaction-categorization-with-cache.ts`

- `BATCH_SIZE = 400` (transactions processed per pass)
- `CONCURRENT_LIMIT = 1` (parallel processing inside the batch)
- `CATEGORY_UPDATE_CONCURRENCY = 3` (`updateMany` concurrency by category)
- `timeBudgetMs` (received from job; used to stop and reenqueue)

### LLM Call Timeout

File: `src/lib/transactions/categorization/llm-caller.ts`

- `HARD_TIMEOUT_MS = 120000` (120s per LLM attempt)
- `STRUCTURED_TOTAL_TIMEOUT_MS` limits total time across structured retries for one call

### Inngest Endpoint Timeout (Vercel)

File: `src/app/api/inngest/route.ts`

- `export const maxDuration = 800` (800s limit per function execution)

## Runtime Parameters (Weekly Digest Scheduler)

File: `src/inngest/functions/weekly-digest-scheduler.ts`

- Schedule: `cron: "0 4 * * 1"` (UTC), equivalent to Monday 01:00 (`America/Sao_Paulo`)
- Function-level retries: `0` (scheduler handles user retries explicitly)
- Per-user concurrency: `10`
- Per-user retries: `2` extra attempts (`3` max total)
- Fixed run period: last closed Monday-Sunday in `America/Sao_Paulo`
- Batch summary counters: `processed`, `sent`, `skipped`, `failed`
  - `sent` includes runtime outcomes `sent` and `queued`
  - `skipped` includes runtime skips and preflight freshness skips before runtime execution

### Weekly Scheduler Gate and Delivery Mode

- Gate behavior:
  - default: enabled
  - disabled only when `INNGEST_DISABLE_WEEKLY_DIGEST=true`
- Freshness gate behavior:
  - looks at the newest transaction sync across accounts and credit cards for each user
  - fresh means the newest sync is inside the existing 6-day UTC window already used by Open Finance sync
  - stale users are skipped immediately with `skipReason=open_finance_data_stale`
  - freshness lookup failures are treated as retryable user attempts and remain visible in scheduler logs and Sentry
- Delivery mode by environment:
  - production (`VERCEL_ENV=production`): real Meta Cloud sender
  - non-production: simulated sender (returns `status="sent"` with deterministic fake provider id and `meta.simulated=true`)
- Simulated mode never calls provider APIs and still runs with `dryRun=false` so runtime persistence remains `SENT/SKIPPED/FAILED`.

### Weekly Scheduler Observability

- Job logs: `batch_started`, `audience_selected`, `audience_prefiltered`, `batch_completed`, `batch_failed`
- User logs: `user_started`, `user_attempt_started`, `user_attempt_outcome`, `user_attempt_failed`, `user_terminal_failure`
- Freshness skip logs: `user_attempt_outcome` with `outcome=skipped` and `skipReason=open_finance_data_stale`
- Runtime logs reuse the canonical weekly digest runtime stages (`create_run`, `build_snapshot`, `generate_candidates`, `resolve_phone`, `evaluate_policy`, `create_pending_delivery`, `render_payloads`, `skip_dry_run`, `send_delivery`, and the matching mark or skip stages)
- Sentry heartbeat messages:
  - `inngest.notifications.weekly-digest-scheduler.started`
  - `inngest.notifications.weekly-digest-scheduler.completed`
  - `inngest.notifications.weekly-digest-scheduler.failed`
- Sentry exceptions:
  - user terminal failures as non-fatal with `stage=user_terminal_failure` and opaque user identifiers
  - freshness lookup failures as warning-level `captureException` during the user attempt
  - batch fatal failures as fatal with `stage=batch_failed`
- Server-side PostHog:
  - `notifications_weekly_digest_scheduler_started`
  - `notifications_weekly_digest_scheduler_completed`
  - `notifications_weekly_digest_scheduler_failed`
  - `notifications_weekly_digest_runtime_outcome_recorded`

Safe scheduler analytics properties are limited to coarse operational fields such as `delivery_mode`, `period_key`, `audience_size`, `processed`, `sent`, `skipped`, `failed`, `stage`, `outcome`, and normalized error classes. Do not emit raw user ids, phones, notification text, or provider payloads.

## Why This Avoids Timeouts

- Each execution handles a small chunk.
- The worker time budget is env-driven (Scenario 3: `TIME_BUDGET_MS = 540000`).
- Fanout spreads work across multiple parallel events.

## How to Test Locally (Inngest Dev Server)

1. Ensure `http://localhost:3000/api/inngest` has been hit at least once (function registration).
2. In Inngest Dev UI, send:

```json
{
  "name": "transaction/categorize.requested",
  "data": { "userId": "<USER_ID>" }
}
```

3. Check in the UI:

- 1 **Categorization Orchestrator** run
- Multiple **Categorization Chunk Worker** runs

4. `npm run dev` logs should include:

- `Fanout: found ...`
- `Fanout: enqueued ...`
- `Categorizing ... (chunk)`

## Observability and Expected Volume

The orchestrator logs `[Fanout Metrics]` using `console.info` and adds a `Sentry.addBreadcrumb` with `category: "categorization.fanout"`. These records include `userId`, number of enqueued chunks (`chunks`), enqueued transactions (`transactions`), and `hasNextPage`. Use them to track real queue volume.

With `FANOUT_LIMIT = 200`, `CHUNK_SIZE = 10` (Scenario 3), and `MAX_CHUNK_RETRIES = 2`, each page of 200 transactions produces:

- 1 orchestrator event (`transaction/categorize.requested`)
- About 20 chunk events (`transaction/categorize.chunk`) per page (`200 / 10`, rounded up)
- Up to 2 extra attempts per chunk when `timeBudgetExceeded`

This means 100 users with 1,000 transactions each can produce roughly 10,500 Inngest events in one execution cycle before retries (about 5 orchestrators + about 100 chunk events per user). Monitor usage and tune `CHUNK_SIZE` and `FANOUT_LIMIT` if queue saturation starts.

## Scenario 3 Rollout Guardrails

Velocity-induced failures are the primary rollback trigger for this profile:

- Roll back if `rate_limited + quota_exceeded + timeout` increases by `>=30%` vs the previous 24h baseline for 15 continuous minutes.
- Roll back if `retries_exhausted` exceeds `1%` of processed chunks for 15 continuous minutes.

Rollback sequence:

1. `CATEGORIZATION_WORKER_CONCURRENCY_LIMIT`: `5 -> 4`
2. `CATEGORIZATION_CONCURRENT_LIMIT`: `4 -> 3`
3. `CATEGORIZATION_CHUNK_SIZE`: `10 -> 8`

Keep `maxDuration=800` unchanged during rollback; it provides execution headroom without increasing request velocity by itself.

## Troubleshooting

### What to Do if Categorization Stops Progressing

1. Check logs for `[Fanout Metrics]` and breadcrumbs in `categorization.fanout`.
2. Inspect `transaction/categorize.chunk` runs in Inngest UI for failures or stalled progress.
3. Search for chunk worker logs with warning/retry/skip markers, especially `Skipping ...`.
4. Check Sentry breadcrumbs and exceptions to identify whether the source is LLM, DB, or validation.

### What Retry Budget Exhaustion Means

The worker requeues the same IDs only up to `MAX_CHUNK_RETRIES = 2`. Once `retryCount` reaches 2, `Skipping ...` is logged and remaining transactions stay uncategorized. Monitor this signal to decide whether to tune `CHUNK_SIZE`, `TIME_BUDGET_MS`, or LLM behavior.

### Timeout Hierarchy and Relationship

These timeouts operate at different scopes:

- `CATEGORIZATION_TIME_BUDGET_MS`  
  Scope: per chunk worker execution.  
  Purpose: stop the chunk before hitting platform limits and reenqueue remaining transactions.

- `CATEGORIZATION_HARD_TIMEOUT_MS`  
  Scope: per LLM attempt.  
  Purpose: cap one call attempt to Gemini.

- `CATEGORIZATION_STRUCTURED_TOTAL_TIMEOUT_MS`  
  Scope: per structured LLM call (across retries).  
  Purpose: cap total structured parse/validation retry time for one transaction classification call.

Practical relationship:

- `HARD_TIMEOUT_MS` controls single-attempt latency.
- `STRUCTURED_TOTAL_TIMEOUT_MS` controls worst-case latency for one structured call with retries.
- `TIME_BUDGET_MS` must still leave room for multiple LLM calls, DB updates, and overhead inside one chunk.

### When to Increase `HARD_TIMEOUT_MS` vs `STRUCTURED_TOTAL_TIMEOUT_MS`

Increase `CATEGORIZATION_HARD_TIMEOUT_MS` when:

- Calls often fail with hard timeout even on first attempt.
- Model responses are valid but frequently arrive just after the current per-attempt limit.

Increase `CATEGORIZATION_STRUCTURED_TOTAL_TIMEOUT_MS` when:

- First attempts often return malformed JSON or schema-invalid payloads.
- Retries succeed, but total timeout expires before retries finish.

Do not increase both blindly. If only retries are timing out, increase total structured timeout first. If first attempts are timing out, increase hard timeout first.

### Cost and Throughput Impact of Retry Configuration

`CATEGORIZATION_STRUCTURED_PARSE_RETRIES` increases potential LLM invocations per structured call.

- Best case: no extra cost (first attempt succeeds).
- Worst case: each structured call performs up to `retries + 1` attempts.
- Operational effect: higher retries can improve success rate but increase latency, token usage, and total spend under unstable output quality.

Tune retries conservatively and monitor both success rate and event volume.

### How to Read Retry and Timeout Warning Logs

- `LLM Caller: Invalid JSON ... (attempt X/Y)`  
  Gemini returned output that structured ingestion could not parse as JSON after candidate extraction/repair attempts.

- `LLM Caller: Schema validation failed ... (attempt X/Y)`  
  JSON parsed, but does not satisfy the requested schema. This is treated as `schema_invalid` and is terminal for that call (no structured retry loop).

- `LLM Caller: Structured failure code=invalid_json|schema_invalid|empty_response|timeout|provider_error`  
  Final structured failure taxonomy emitted by `callLLM` for retry/telemetry classification.

- `fingerprint=...` and `repeatedFingerprint=true` in warnings  
  Indicates repeated malformed payload shape between attempts. For `invalid_json` retries, `callLLM` appends a `[Structured output correction]` suffix to the original prompt on every retry; `repeatedFingerprint=true` adds an extra sentence emphasizing repeated invalid format.

- `LLM Caller: CATEGORIZATION_STRUCTURED_TOTAL_TIMEOUT_MS (...) is lower than CATEGORIZATION_HARD_TIMEOUT_MS (...)`  
  Structured total timeout is constraining each attempt. The total timeout becomes the effective cap and may cut retries earlier than expected.

If warning frequency rises, review prompt/schema quality before increasing timeouts.

### Structured Response Canonicalization

When `callLLM` is used with `schemaName`, successful responses now return canonical JSON (`JSON.stringify(validatedObject)`) instead of the raw model text. This guarantees stable formatting for downstream parsing while preserving the same `Promise<string>` interface.

### Reading Detailed Chunk Failures

When a chunk produces retryable LLM failures, the worker emits structured diagnostics in:

- `console.warn` under `[INNGEST_CHUNK_RETRYABLE]`
- Sentry warning message (`categorization chunk retryable failures`)

Look for:

- `dominantReason` and `reasonBreakdown` (for example `rate_limited=2, quota_exceeded=1`)
- `retryableFailureSamples` with `transactionId`, normalized reason, `llmReason`, `errorName`, and truncated `errorMessage`
- `llm_error_reason` and `velocity_failure_reason` tags to correlate retries quickly

This helps differentiate transient provider pressure (`rate_limited`, `provider_unavailable`, `timeout`) from quota/config problems (`quota_exceeded`) without opening the full stack trace.

If an unexpected worker exception escapes orchestration, check:

- `console.error` under `[INNGEST_CHUNK_WORKER_ERROR]`
- Sentry exception with `stage=categorization.chunk-worker` and fatal severity (`level=error` via the fatal severity map)
- Sentry extras for recovery context (`recoveryContractVersion`, recovery step IDs, `remainingCountSource`, `finalizeStatus`)
- Terminal `SyncJob` metadata with `categorizationFailureReason=chunk_worker_failed`

### Recommended Metrics and Dashboards

- Capture `[Fanout Metrics]` to track split volume by page and user, then correlate with Inngest quotas.
- Build dashboards for `transaction/categorize.chunk` success vs failure, `chunk retry`, and `time_budget_exceeded`.
- Track `transaction/categorize.requested` and `transaction/categorize.chunk` per second to catch quota pressure early.
- Use Sentry breadcrumbs with `category: "categorization.fanout"` to connect failures to specific fanout batches.

## Configuration Notes

### Time Budget

Scenario 3 uses `TIME_BUDGET_MS = 540000`, leaving about 260 seconds of margin before the 800s Fluid Compute limit for retries, DB updates, and Inngest overhead. Adjust carefully if you need more throughput, and monitor velocity-induced failure tags (`rate_limited`, `quota_exceeded`, `timeout`, `retries_exhausted`) to confirm stability.

### Velocity Failure Tag Convention

`velocity_failure_reason` is always present in Sentry tags for categorization failures. When no velocity-related failure applies, it is set to `"none"`; otherwise it uses one of `rate_limited`, `quota_exceeded`, `timeout`, or `retries_exhausted`.
