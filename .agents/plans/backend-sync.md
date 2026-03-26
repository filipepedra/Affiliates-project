# Backend Sync Orchestration via Inngest

This ExecPlan is a living document and must follow `.agents/PLANS.md`. Keep `Progress`, `Surprises & Discoveries`, `Decision Log`, and `Outcomes & Retrospective` updated as work proceeds.

## Purpose / Big Picture

After implementing this plan, a user’s transaction sync and categorization will run entirely in the backend through a single Inngest-driven pipeline. The frontend will only start a sync and poll status; cron and the `sync-user` script will reuse the same pipeline. Observable behavior: starting a sync returns a `jobId`; polling shows progress; transactions are unified and categorized without client orchestration. The pipeline will be more granular and fault‑tolerant: accounts/card listing or detail failures (e.g., API quota 423) will not block balances, bills, limits, or transaction sync for entities already known in the database.

## Progress

- [x] (2025-12-01T18:57Z) Create Prisma schema/table `sync_jobs` with indices and migrate. (Schema added; migration applied `20251201185735_sync_jobs`.)
- [x] (2025-12-01T15:30Z) Implement `src/open-finance/syncUserPipeline.ts` (orchestrator + helpers) with mode auto/full/incremental and progress updates. (Orchestrator scaffolded with step tracking, progress, Sentry, enqueue categorize; core sync steps currently placeholders.)
- [x] (2025-12-01T15:35Z) Add Inngest function `open-finance/sync.requested` wired to the pipeline with per-user concurrency and retries.
- [x] (2025-12-01T15:45Z) Add API routes `POST /api/open-finance/sync` and `GET /api/open-finance/sync/:jobId` using sync_jobs and Inngest enqueue.
- [x] (2025-12-01T19:30Z) Implement real sync steps via `src/open-finance/sync-steps.ts` and wire into `syncUserPipeline` (consents, accounts, txs, cards, bills, card txs, unified + categorize enqueue).
- [x] (2025-12-01T19:45Z) Cron now enqueues jobs (enqueue mode) in batches with mode incremental.
- [x] (2025-12-01T20:00Z) Script `sync-user` enqueues the event by default; `--inline` runs the pipeline directly.
- [x] (2025-12-01T20:20Z) Home page refactored to start/poll sync via the new endpoint; progress bar consumes job status.
- [x] (2025-12-01T20:25Z) Adapt cron (every 2 days) and `scripts/sync-user` to enqueue the same event; add `--inline` debug flag.
- [x] (2025-12-01T20:25Z) Update home page logic to start sync, poll status, drive existing progress bar via status API, keep admin-dev skip.
- [x] (2025-12-01T20:25Z) Add Sentry breadcrumbs/tags (jobId, userId, step, mode, trigger) and error capture in pipeline and routes. (Added navigation hook in instrumentation-client, guarded Inngest PUT handler to avoid parse errors.)
- [x] (2025-12-08T19:05Z) Prisma/schema/migrations aligned with prod; `SyncJob.dedupeKey` marked as `@unique`, extra migration removed, Prisma Client regenerated, `prisma migrate status` ok.
- [x] (2025-12-08T19:20Z) POST `/api/open-finance/sync` agora gera `id` (randomUUID) e reaproveita/atualiza `SyncJob` por `dedupeKey`, evitando P2002 em chamadas concorrentes/repetidas.
- [ ] (2025-12-09T17:30Z) Tests: added unit tests for `enqueueSyncJob` (dedupe, P2002, enqueue error), integration for `performDailyTransactionSync` with mocked helper, POST `/api/open-finance/sync` with mocked helper, CLI script `sync-user-data` with exit/enqueue/reuse, and a smoke test for `syncUserPipeline` ensuring initial update. Full suite still fails due to pre-existing issues (ESM `decode-uri-component` via `query-string` in api/consents and JSX parsing in `use-bank-connection.test.tsx`). General lint/tests pending.
- [ ] (pending) Outcomes & retrospective updated after implementation.
- [x] (2025-12-09T00:00Z) Remove direct sync hooks from the UI (`use-sync-transactions`, `use-sync-credit-card-transactions`, admin-mode stubs) and their usages, consolidating 100% of the flow in the Inngest pipeline.
- [x] (2025-12-09T15:10Z) Removed the `--inline` mode from the `sync-user` script, keeping only Inngest enqueue.
- [x] (2025-12-09T15:40Z) Renamed trigger `MANUAL` to `CLIENT` to clarify jobs started from the client UI.
- [x] (2025-12-09T17:05Z) Unify the three entrypoints (route, cron, script) via an enqueue helper that creates/reuses `syncJob` before publishing the Inngest event, with the correct trigger.
- [x] (2025-12-09T18:45Z) Rename the cron function to `enqueueDailyOpenFinanceSync`, adjust routes to `/sync-open-finance`, enrich logs with context tags, and update tests/imports to match the new name.
- [x] (2025-12-10T16:30Z) Remove `mode` as input from event/route/cron/script; incremental vs full decision moves to the `account-transactions` and `card-transactions` stages based on `lastTransactionSync` (<6 days uses \*-current endpoint; fallback on empty/error; ≥6 days or null uses full). `mode` column becomes observability of the effective mode; dedupeKey no longer depends on mode; update tests/observability.
- [x] (2025-12-11T00:00Z) Refactor pipeline into granular, best‑effort stages with DB fallback: `accounts-details`, `accounts-balance`, `account-transactions`, `credit-cards-details`, `bills`, `credit-cards-limits`, `card-transactions`. Later stages still run if earlier ones fail, using persisted DB entities when needed.

## Surprises & Discoveries

- P2002 on `SyncJob.dedupeKey` after making it unique; repeated/concurrent sync calls created a new row instead of reusing. Fixed by reusing/updating the existing job and handling the creation race.
- Consents with only card scopes or only account scopes were being used for all endpoints, resulting in `PERMISSOES_INVALIDAS` on account/card calls. Missing filter for minimum permissions in the pipeline.
- serializeConsent removed `consentId`, returning only `id/urn`; the pipeline read `consent.consentId` and passed `undefined` to the token manager, generating `consent:undefined` tokens and `PERMISSOES_INVALIDAS`.
- Daily cron and CLI script enqueued events without creating `syncJob`; the pipeline failed on the initial `prisma.syncJob.update` and polling couldn't find status for those jobs. (Discovered when reviewing dedupe/trigger per entrypoint.)
- Full test suite fails due to prior issues: `query-string`/`decode-uri-component` not transpiled in API tests (`api.test.ts`, `/consents/create`) and JSX parsing in `use-bank-connection.test.tsx`. New helper/cron tests pass in isolation.

## Decision Log

- Decision: Use a single orchestrator `syncUserPipeline` in `src/open-finance` with helpers in the same module; Inngest event `open-finance/sync.requested` calls it.  
  Rationale: keeps one code path for cron, script, and client-triggered sync.  
  Date/Author: 2025-12-01 / assistant.
- Decision: Dedupe by userId—if a job is pending/running, POST returns 200 with existing jobId; new job only when last is success/error/canceled.  
  Rationale: avoids duplicate work and conflicting writes.  
  Date/Author: 2025-12-01 / assistant.
- Decision: Modes—front/client `auto` (full on first sync, incremental later), cron `incremental`, script `sync-user` default `full`.  
  Rationale: minimizes load while keeping backfill available and keeps a single execution surface.  
  Date/Author: 2025-12-01 / assistant.
- Decision: Inngest required; if unavailable, start endpoint returns 503 (no inline fallback).  
  Rationale: avoids inconsistent paths and keeps retries/observability consistent.  
  Date/Author: 2025-12-01 / assistant.
- Decision: Progress mapping reuses current home-stage percentages; status includes step labels and meta counts.  
  Rationale: preserves UX of existing progress bar.  
  Date/Author: 2025-12-01 / assistant.
- Decision: Concurrency—per-user key for sync; categorization keeps its own per-user key; global limit ~5; cron enqueues users in batches (e.g., 20/min).  
  Rationale: control load and stay within Inngest Hobby limits (~27–33k exec/month with 100 users @4 tx/day).  
  Date/Author: 2025-12-01 / assistant.
- Decision: Sentry—error capture plus breadcrumbs/tags (`jobId`, `userId`, `step`, `mode`, `trigger`); redact sensitive IDs in messages.  
  Rationale: debuggability with minimal PII exposure.  
  Date/Author: 2025-12-01 / assistant.
- Decision: Skip admin in dev remains front-only; backend accepts but front won’t call.  
  Rationale: keep DX without complicating API.  
  Date/Author: 2025-12-01 / assistant.
- Decision: `SyncJob` creation now sets `id` via `randomUUID` in the start route (schema has no default).  
  Rationale: avoid ValidationError for missing id.  
  Date/Author: 2025-12-08 / assistant.
- Decision: Deduplication is now based on a unique `dedupeKey`; if a job already exists, return or reuse the same row (resetting status/step/progress) and handle P2002 races by returning the existing job.  
  Rationale: respect the unique constraint and allow re-triggers without failure.  
  Date/Author: 2025-12-08 / assistant.
- Decision: Filter consents by minimum permissions before using them in account stages (`ACCOUNTS_*`) and card stages (`CREDIT_CARDS_ACCOUNTS_*`) to avoid calls with invalid scopes.  
  Rationale: remove `PERMISSOES_INVALIDAS` errors when the user has consents split by product.  
  Date/Author: 2025-12-08 / assistant.
- Decision: Include `consentId`/`consentIdUrn` in `serializeConsent` to keep compatibility with pipeline/backend that expects `consent.consentId`.  
  Rationale: avoid tokens with `consent:undefined` and permission errors.  
  Date/Author: 2025-12-08 / assistant.
- Decision: Eliminate direct sync paths via hooks (`use-sync-transactions`, `use-sync-credit-card-transactions`) and keep only the Inngest pipeline triggered by `useSyncJob`/cron/script.  
  Rationale: reduce dead code, avoid logic divergence, and guarantee a single observable sync path.  
  Date/Author: 2025-12-09 / assistant.
- Decision: Remove the `--inline` mode from `scripts/sync-user` to simplify and keep a single execution path (Inngest) with consistent retries/observability.  
  Rationale: avoid logic bifurcation and behavioral differences between inline and worker.  
  Date/Author: 2025-12-09 / assistant.
- Decision: Rename trigger `MANUAL` to `CLIENT` to clarify when a job was started from the client UI (vs cron or script).  
  Rationale: clearer observability and tagging for job origin.  
  Date/Author: 2025-12-09 / assistant.
- Decision: Introduce a single enqueue helper (`enqueueSyncJob`) that creates or reuses `syncJob` (dedupeKey = `userId:mode`), resets status/step/progress/error/meta, sets trigger by origin (CLIENT/CRON/SCRIPT), and only then publishes the Inngest event for all entrypoints (route, cron, script).  
  Rationale: prevent pipeline failure due to missing record, guarantee consistent polling/dedup across origins, and align observability.  
  Date/Author: 2025-12-09 / assistant.
- Decision: Rename the cron routine to `enqueueDailyOpenFinanceSync`, align routes to `/api/cron/sync-open-finance`, and enrich logs with tags (`action=enqueue`, `trigger=cron`, `mode=incremental`, `scope=open_finance`), updating imports/tests to the new name.  
  Rationale: reflect that cron only enqueues (does not process inline), clarify the broad Open Finance scope, and improve observability filtering without divergent semantics.  
  Date/Author: 2025-12-09 / assistant.
- Decision: `mode` is no longer an input; each stage decides incremental vs full. `account-transactions` uses the account `lastTransactionSync`: <6 days → `/accounts/v2/accounts/{accountId}/transactions-current`; ≥6 days or `null` → `/accounts/v2/accounts/{accountId}/transactions`.  
  Rationale: move the heuristic closer to sync data, reduce caller divergence, and avoid an external parameter.  
  Date/Author: 2025-12-10 / assistant.
- Decision: `card-transactions` uses the card `lastTransactionSync`: <6 days → `/credit-cards-accounts/v2/accounts/{creditCardAccountId}/transactions-current`; if empty or error, try `/accounts/v2/accounts/{creditCardAccountId}/bills/{billId}/transactions`; ≥6 days or `null` → `/credit-cards-accounts/v2/accounts/{creditCardAccountId}/transactions`.  
  Rationale: align cards to the same criteria, with bills fallback when the current API returns no data.  
  Date/Author: 2025-12-10 / assistant.
- Decision: The `mode` column in `sync_jobs` is kept as an observability field, storing the effective mode used by each run/stage (e.g., `accounts_incremental`, `accounts_full`, `cards_incremental`, `cards_full`).  
  Rationale: preserve history/debugging without relying on input.  
  Date/Author: 2025-12-10 / assistant.
- Decision: Freshness threshold is exactly 6 days; compare `Date.now() - lastTransactionSync < 6 * 24h`, truncating dates to UTC to avoid drift; value is parameterized in tests (`freshnessDays` default 6).  
  Rationale: avoid timezone/clock drift and make tests easier.  
  Date/Author: 2025-12-10 / assistant.
- Decision: Null `lastTransactionSync` always implies the full path. Errors on `*-current` endpoints or empty responses trigger fallback (full for accounts; bills/full for cards).  
  Rationale: ensure progress even with transient failures or gaps.  
  Date/Author: 2025-12-10 / assistant.
- Decision: `dedupeKey` becomes independent of mode, using `userId:sync` to avoid concurrent parallel jobs for the same user now that mode is not externally parameterized.  
  Rationale: keep deduplication effective after removing the mode parameter.  
  Date/Author: 2025-12-10 / assistant.

## Outcomes & Retrospective

- Pending completion.

## Context and Orientation

- Current home page (`src/app/page.tsx`) orchestrates syncing and categorization client-side via hooks like `useSyncTransactions`, `useSyncCreditCardTransactions`, and `syncUnifiedTransactions` API calls, showing a progress bar. This must move server-side.
- Backend pieces: `src/lib/cron-sync.ts` handles daily-like sync for multiple users; `src/inngest/functions/categorize-transactions.ts` processes categorization in chunks via Inngest; `src/lib/api.ts` exposes client-side axios wrappers.
- New storage: Prisma model `sync_jobs` will track job status, step, progressPct, mode, trigger, meta counts, error, timestamps; indices on `userId`, `status`, `createdAt`.
- Inngest is already configured (`src/inngest/client.ts`); new function `open-finance/sync.requested` will run the pipeline with per-user concurrency.
- Cron runs every 2 days (existing cadence) and will enqueue events instead of bespoke logic.
- Script `scripts/sync-user` exists; enqueues by default (no inline mode).
- From this point on, the pipeline will not receive `mode` as input; each stage decides incremental/full using the persisted `lastTransactionSync` per account/card, and `sync_jobs.mode` will be used only to record the effectively chosen mode.
- Stages will be more granular: split account registration/details from balances and from transactions, and split credit card registration/details from bills, limits, and transactions. When a listing/details stage fails (quota/transient error), subsequent stages fall back to accounts/credit cards already stored in the user’s database.

## Plan of Work

Describe edits in order:

1. Add Prisma model `sync_jobs` with fields described in Context; run migration. Ensure idempotent re-run.
2. Implement `src/open-finance/syncUserPipeline.ts` with granular, best‑effort stages:
   - `consents`
   - `accounts-details` (list accounts, fetch details, upsert without depending on balances)
   - `accounts-balance` (fetch balances; if the list is empty/partial, use DB fallback)
   - `account-transactions` (transactions-current or full; if the list is empty/partial, use DB fallback)
   - `credit-cards-details` (list credit cards, fetch details, upsert without depending on bills/limits)
   - `bills` (fetch bills; use DB fallback when needed)
   - `credit-cards-limits` (fetch limits; use DB fallback when needed)
   - `card-transactions` (transactions-current or full; bills fallback when current fails/returns empty; if the list is empty/partial, use DB fallback)
   - `unified`
   - `categorization-enqueued`
     Each stage should catch and record its own failure in `sync_jobs` without aborting subsequent stages, except for clearly fatal guards (e.g., missing CPF). Modes incremental/full remain decided per-stage by `lastTransactionSync` as per Decision Log. Update `sync_jobs` per stage with progressPct, meta counts, and observed mode. Add Sentry tags/breadcrumbs including which source was used (API vs DB fallback).
3. Add Inngest function `open-finance/sync.requested` that receives `jobId`, `userId`, `trigger` (no `mode`), calls the pipeline, per-user concurrency, retries with backoff, marks job success/error/finishedAt, and records observed mode.
4. Extract reusable helper `enqueueSyncJob({ userId, trigger })` (likely in `src/lib/open-finance/enqueue-sync-job.ts` or similar) that calculates dedupeKey (`userId:sync`), creates or reuses `syncJob` resetting status/step/progress/error/meta, sets trigger, handles P2002, and then publishes the Inngest event with `{ jobId, userId, trigger }`.
5. Use the helper in `src/app/api/open-finance/sync/route.ts` instead of the current inline logic (remove `mode` parameter from payload/validation).
6. Use the helper in the cron `src/lib/cron-sync.ts` before sending events, keeping limits/batches and removing dependency on `mode`.
7. Use the helper in the CLI script `scripts/sync-user-data.ts`, keeping only enqueue mode, without a mode flag.
8. Refactor home page: replace client orchestration with call to POST start sync (unless admin dev skip), store jobId, poll status via GET, drive existing progress bar and toasts using returned step/progress/meta; remove redundant effects/hooks accordingly.
9. Add Sentry instrumentation in routes and pipeline per Decision Log, recording which endpoint was chosen per account/card and which fallback was used.
10. Remove direct sync hooks (`use-sync-transactions`, `use-sync-credit-card-transactions`, admin stubs and wiring in `FinancesView`) so only the pipeline is used on the frontend.
11. Tests: update and add unit tests for:
    - DB fallback when account/credit-card listing fails,
    - granular steps and their meta/progress,
    - incremental vs full decisions via `lastTransactionSync` and existing fallbacks,
    - the new `credit-cards-limits` stage.
      Adjust existing tests for new names/flow. Run `npm run lint` and `npm run test` (general suite may have pre-existing failures; ensure relevant local tests pass).
12. Rename `performDailyTransactionSync` to `enqueueDailyOpenFinanceSync`, change cron routes to `/sync-open-finance`, enrich logs with context tags, and update imports/tests to reflect the new name and scope.

## Concrete Steps

- Workdir: `/Users/thomasmachado/Github/worktrees/backend-sync`.
- Commands to run during implementation (execute when relevant steps are done):
  npm run lint
  npm run test
- Prisma migration command (when model added):
  npx prisma migrate dev --name sync_jobs
- Executed: npx prisma generate (2025-12-01T15:50Z).
- Executed: npx prisma migrate dev --name sync_jobs (2025-12-01T18:57Z).

## Validation and Acceptance

- Start dev server (`npm run dev`), log in as a regular user, trigger sync from home; expect POST to return jobId, polling endpoint shows progressing steps; upon completion, unified transactions appear and categorization enqueued/completed; progress bar reflects server status.
- Cron: after a scheduled run, `sync_jobs` entries for users appear with status success; no duplicate running jobs per user. If API listing is rate‑limited, later steps still progress using DB fallback, and job meta indicates fallback source.
- Script: `npm run sync:user -- --user <id>` returns a jobId; there is no inline execution and it does not accept `mode`.
- Tests: `npm run test` passes; new tests cover pipeline decisions and API behavior; `npm run lint` passes.
- Errors surface in Sentry with tags (jobId, userId, step, mode, trigger) on failures.

## Idempotence and Recovery

- Re-running start during an active job returns the existing jobId; no duplicate work.
- Prisma migration is additive; safe to rerun in dev (reset if needed) but caution on prod.
- If Inngest is unavailable, start returns 503; retry later. Failed jobs marked error can be retried with a new start request.

## Artifacts and Notes

- None yet. Add brief transcripts (HTTP start/status, test output) after execution.

## Interfaces and Dependencies

- API: POST `/api/open-finance/sync` → `{ jobId, status }`; GET `/api/open-finance/sync/:jobId` → `{ status, step, progressPct, meta, error }`.
- Inngest: event/function `open-finance/sync.requested` with payload `{ jobId, userId, trigger }`; concurrency key `sync-{userId}`; categorization already uses `transaction/categorize.requested` per user.
- Prisma model `sync_jobs`: fields id uuid, userId string, status enum, step string, progressPct int, mode enum (observability of effective mode), trigger enum, dedupeKey string (no `mode`), message string?, error string?, meta Json, startedAt/finishedAt/createdAt/updatedAt DateTime; indices on userId, status, createdAt.

---

Revision note (2025-12-01): Reformatted into PLANS.md-compliant ExecPlan, adding living-document sections and decisions.
Revision note (2025-12-09): Recorded decision and step to rename cron to `enqueueDailyOpenFinanceSync`, change routes to `/sync-open-finance`, enrich logs with context tags, and align imports/tests with the new name/scope.
Revision note (2025-12-10): Updated to remove `mode` as input, move incremental/full decision to stages with a 6-day criterion and error/empty fallback, keep `mode` column only for observability, adjust dedupeKey, and plan changes in events/entrypoints/tests.
Revision note (2025-12-11): Approved and recorded refactor to a more granular, fault‑tolerant pipeline with DB fallback and the new `credit-cards-limits` stage.
