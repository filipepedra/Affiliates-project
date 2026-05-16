# Open Finance Sync (data)

## Overview

This document explains, step by step, how the Open Finance data sync system works in the backend. It covers the entry points that trigger the sync, SyncJob creation, the Inngest event consumption, and the pipeline execution with its stages. It also explains the incremental vs full rules and the role of lastTransactionSync and lastTransactionUpdate. The goal is to reflect the current code behavior.

## Diagram

```mermaid
 flowchart TD
    %% Entry points
    subgraph Home["1) Home (botão sync)"]
      H1["POST /api/open-finance/sync<br>trigger=CLIENT"]
    end

    subgraph Cron["2) Inngest scheduler diário (produção)"]
      C1["Inngest cron<br>`0 7 * * *` (UTC)"]
      C2["daily-open-finance-sync"]
      C3["markStaleSyncJobs"]
      C4["enqueueDailyOpenFinanceSync"]
      C5{"para cada user com consent AUTHORIZED<br>trigger=CRON"}
      C1 --> C2 --> C3 --> C4 --> C5
    end

    subgraph Script["3) Script local"]
      S1["npm run sync:user <id|email><br>trigger=SCRIPT"]
    end

    %% Shared enqueue + event (fora dos subgraphs)
    H1 --> SJ
    C5 --> SJ
    S1 --> SJ
    SJ["enqueueSyncJob<br>dedupeKey = userId:sync<br>cria/reusa SyncJob
  PENDING<br>mode=AUTO; trigger=CLIENT/CRON/SCRIPT<br>→ publica evento"]

    SJ --> E["Inngest event `open-finance/sync.requested`<br>(jobId,userId,trigger)"]
    E --> F["Função Inngest `open-finance-sync-user`<br>concurrency=1 por
  user<br>retries=2"]
    F --> P["syncUserPipeline"]

    %% Pipeline steps
    P --> P1["consents"]
    P1 --> P2["resources"]
    P2 --> P3["accounts-details"]
    P3 --> P4["accounts-balance"]
    P4 --> P5["account-transactions<br>current(7d) OR full(12m)"]
    P5 --> P6["credit-cards-details"]
    P6 --> P7["bills"]
    P7 --> P8["credit-cards-limits"]
    P8 --> P9["card-transactions<br>current(7d) OR bills fallback(30d) OR full(12m)"]
    P9 --> P10["unified"]
    P10 --> P11["categorization-enqueued<br>`transaction/
  categorize.requested`<br>SyncJob SUCCESS"]

    %% Erros fatais (ex.: sem CPF) e falhas ao publicar evento marcam ERROR
    P -->|fatal| PX["SyncJob ERROR + Sentry"]

    style P11 fill:#c1f1c1,stroke:#2f8f2f
    style PX fill:#ffd6d6,stroke:#c22
    style C3 fill:#f0f0f0,stroke:#999
```

## Entry points (how sync is triggered)

1. Home (app): `POST /api/open-finance/sync`.
2. Daily scheduler: Inngest function `daily-open-finance-sync` (production only), with cron `0 7 * * *` (07:00 UTC / 04:00 BRT).
3. Local script: `npm run sync:user <id|email>`.

All of these call `enqueueSyncJob`, which deduplicates and publishes the Inngest event.
Important:

- The daily Inngest scheduler enqueues **1 job per user** with an authorized consent.
- Home and Script enqueue **1 job for a single user** (the logged user or the user passed in the CLI).

## Enqueueing and SyncJob

- `enqueueSyncJob` uses `dedupeKey = userId:sync` to prevent concurrent jobs per user.
- If a SyncJob exists with `PENDING` or `RUNNING`, it is reused (no new job enqueued).
- Otherwise it creates or reuses a SyncJob, sets `status=PENDING`, `mode=AUTO`, and `trigger` (CLIENT/CRON/SCRIPT).
- Then it publishes the `open-finance/sync.requested` event with `{ jobId, userId, trigger }`.
- If publishing fails, the SyncJob is marked `ERROR`.

### Consent-authorized immediate enqueue + replay

- `POST /api/consents` now detects transitions where a consent changes to `AUTHORISED` (`previousStatus !== AUTHORISED` and `apiStatus === AUTHORISED`).
- When at least one transition is detected, the route does a best-effort sync orchestration:
  - Calls `enqueueSyncJob({ trigger: CLIENT })` immediately.
  - If enqueue reuses an active job (`PENDING`/`RUNNING`), it marks replay intent in `SyncJob.meta` (`consentReplayRequested*` fields) on that active job.
- Replay metadata is internal operational state, not part of public sync APIs.
- If enqueue/replay-flag persistence fails, consent sync response still succeeds; errors are logged and sent to Sentry as warnings.
- Manual sync limits in `POST /api/open-finance/sync` stay unchanged (3 requests/10 min). The consent-driven path bypasses that endpoint and relies on server orchestration.

## syncUserPipeline x sync-steps

- `syncUserPipeline` **orchestrates** the stages: calls each sync function in order, updates `SyncJob` (status, step, progress), and handles errors.
- `sync-steps.ts` **implements** the logic for each stage (consents, accounts, balances, transactions, cards, bills, limits).
- `syncUserPipeline` runs **once per job** and, inside each stage, the corresponding function loops over accounts/cards from **all active consents**.
- In other words, **each stage is global to the user**, and inside the stage it iterates over consents/accounts/cards as applicable.

## Account ownership model (brand-scoped account + user access link)

- `Account` is a canonical Open Finance bank-account resource keyed by `brandId + accountId`, where `brandId` comes from the approved `Consent` and `accountId` remains the external Open Finance account ID.
- Browser/API account selectors use internal `Account.id`; serializers still expose the external Open Finance ID as `accountId` for display/debug compatibility. `/api/accounts/[accountId]/*` route params are therefore internal account IDs, not external Open Finance IDs.
- User-level ownership is tracked by `UserAccountAccess` (`userId`, `accountDbId`, `accountId`, `consentId`), with one primary link per `(userId, accountDbId)`.
- `Transaction` keeps the external `accountId` but persists and dedupes by `accountDbId + transactionId`; downstream user visibility is projected in `UnifiedTransactions` with `accountDbId` for bank-account source filters.
- When the same brand-scoped account appears through multiple consents for the same user, `UserAccountAccess` applies a status-first replacement rule:
  authorized consents always beat non-authorized ones; when both sides have the same authorization class, the newer `Consent.statusUpdateDateTime` wins; ties keep the existing link.

## Observability and metadata hygiene

Sync logs and public job metadata must not include raw Open Finance account IDs, consent IDs, resource IDs, or transaction IDs. Runtime logs should use counts, stages, booleans, and coarse mode summaries. Stored `SyncJob.meta` should expose aggregate mode counts rather than maps keyed by provider/account identifiers; legacy raw-ID fields are stripped by the sync-job serializer if present on older records.

## Inngest event and orchestration

- The Inngest function `open-finance-sync-user` consumes the `open-finance/sync.requested` event.
- Concurrency: 1 per `userId`. Retries: 2.
- It only sets Sentry tags and calls `syncUserPipeline`.

## Pipeline: stages and order

`syncUserPipeline` updates the SyncJob with status, stage, and progress. The order is fixed:

1. `consents`
2. `resources`
3. `accounts-details`
4. `accounts-balance`
5. `account-transactions`
6. `credit-cards-details`
7. `bills`
8. `credit-cards-limits`
9. `card-transactions`
10. `unified`
11. `categorization-enqueued`

At the end, it marks the SyncJob as `SUCCESS`.

### Stage 1: consents

- Runs `syncConsentsForUser` and filters approved consents (`AUTHORISED`).
- Stage 1 does **not** apply any fixed historical date cutoff to consent eligibility.
- Any consent that ends in a non-authorized state (`status != AUTHORISED`) immediately has all linked `Resource` rows soft-deactivated to `UNAVAILABLE` (no hard delete).
- If the user has no CPF, the sync aborts (fatal error) and the job becomes `ERROR`.

### Stage 2: resources

- Sync is resources-first:
  1. For each authorized consent, call `/resources`.
  2. Upsert `Resource` rows by `(consentId, resourceId)`.
  3. Mark rows not present in the current snapshot as `UNAVAILABLE`.
  4. Build available key sets for accounts and cards from `Resource.status=AVAILABLE`.
- Stage 2 currently persists inventory for `ACCOUNT`, `CREDIT_CARD_ACCOUNT`, `FINANCING`, `INVOICE_FINANCING`, `LOAN`, `TREASURE_TITLE`, `FUND`, `CREDIT_FIXED_INCOME`, `BANK_FIXED_INCOME`, and `VARIABLE_INCOME`.
- Downstream stages currently consume only `ACCOUNT` and `CREDIT_CARD_ACCOUNT` worksets; the other resource families are stored for inventory completeness and future flows.
- Resource inventory is considered usable only when linked to `Consent.status=AUTHORISED`; non-authorized consents are excluded from resource worksets and per-consent inventory reads.
- When Stage 2 detects `AUTHORISED` consents but no account/card workset (`resourcesAvailableAccounts=0` and `resourcesAvailableCards=0`), it emits diagnostic signal `AUTHORISED_CONSENTS_WITHOUT_RESOURCE_WORKSET` (`console.warn` + Sentry warning) and continues without failing the stage.
- If `/resources` fails for one or more consents, the pipeline still reuses persisted inventory for those consents, but the stage is marked as failed (non-fatal) via `stepStatus.resources=failed`.
- Stage 2 now classifies refresh failures:
  - Generic refresh failure: keeps the previous behavior (fallback to persisted inventory for that consent).
  - Provider code `FALHA_FLUXO_REFRESH_TOKEN` (direct payload `code` or nested `errors[].code`): force-rejects that consent to `REJECTED` and atomically marks all active resources as `UNAVAILABLE`.
- For `FALHA_FLUXO_REFRESH_TOKEN`, Stage 2 returns an empty in-memory resource set for the affected consent in that run (it does not reuse persisted `AVAILABLE` resources), so downstream worksets exclude the broken consent immediately while other consents continue normally.
- SyncJob metadata keeps `resourcesRefreshFailedCount` (all refresh failures) and now also exposes `resourcesReauthorizationRequiredCount` (subset requiring reconnection).
- Direct per-consent API sync routes now surface this degraded state as an error when refresh fails and there are no usable resources in the persisted snapshot (instead of silently returning success with empty worksets).
- Browser sync-status endpoints now serialize terminal sync errors into a small safe contract:
  - reconnection-required failures return `Sua conexão expirou. Reconecte a instituição para continuar a sincronização.`
  - other terminal failures return `Não foi possível concluir a sincronização.`
  - raw provider/runtime error strings stay in persistence/observability only; they are not returned to browser clients.
- If the whole stage fails unexpectedly (throw), the pipeline keeps going with persisted baseline inventory loaded from DB (non-fatal).

## Other resource invalidation entry points

- Consent revoke route (`DELETE /api/consents/[consentId]`):
  - After a successful upstream revoke call, local persistence runs in one DB transaction:
    1. set consent status to `REJECTED`;
    2. mark all linked active resources as `UNAVAILABLE`.
  - If upstream revoke succeeds but local transaction fails, the API returns error and captures this as a dedicated partial-failure signal for operators.
- Mid-pipeline unhealthy consent handling (stages 3/6 detail fetches):
  - When a consent starts failing with unhealthy signals (for example 401/expired token), sync force-rejects that consent and invalidates its resources atomically.
  - This prevents later stages from continuing to use stale `AVAILABLE` resources for that consent in the same pipeline run.
- Clerk `user.deleted` webhook (`POST /api/webhooks/clerk`):
  - Triggered when a user deletes their account via the Clerk UserProfile modal.
  - Before the cascading DB deletion, all `AUTHORISED` consents are revoked in the Open Finance API in parallel (`Promise.allSettled`) and the token cache entry for each is cleared via `openFinanceTokenManager.cleanup(consentId)`.
  - Revocation is best-effort: failures are logged and captured to Sentry (`failure_class: consent_revocation_failed`) but do not block the local data deletion.
  - Runs a cascading DB deletion for all user data (consents, resources, accounts, cards, splits, etc.) via `deleteUserData` in `src/lib/delete-user.ts`.
- Orphan-user cleanup in `POST /api/users/setup`:
  - If the Clerk webhook previously failed, a re-registering user may trigger a `P2002` unique constraint on email or CPF during setup.
  - When detected, `deleteUserData` is called on the orphaned Clerk identity (same email AND CPF must match before deletion) before retrying the upsert.

### Stages 3-4: accounts-details and accounts-balance

- Syncs accounts details and balance.
- Account workset is filtered by resources discovered in Stage 2 (`Resource.type=ACCOUNT`, `status=AVAILABLE`).
- Details refresh policy is global (for `CLIENT`, `CRON`, and `SCRIPT`):
  1. refresh when local account does not exist;
  2. refresh when `detailsSyncedAt` is null or stale by 7 or more UTC days;
  3. otherwise skip `/accounts/{id}` and keep persisted details in the workset.
- Stage `accounts-details` resolves `UserAccountAccess` in three steps for the acting user workset:
  1. prefetch existing links once (`userId + accountDbId` for brand-scoped accounts) with consent status metadata;
  2. resolve per-account winners in memory with the same precedence rule (authorized beats non-authorized; otherwise newest `statusUpdateDateTime`; tie keeps existing);
  3. persist only diffs in batch (`createMany` for new links, grouped `update` for consent changes).
- Even when details are skipped as fresh, the account still participates in this in-memory access resolution and can update its primary consent link.
- Hydrate each account via `/accounts/{id}` only when refresh is required; balances still sync via `/accounts/{id}/balances`.
- Accounts are upserted from per-ID responses by scoped identity (`where: { brandId_accountId }`), while per-user access is tracked separately.
- During the account-identity migration, legacy `Account` rows without any `UserAccountAccess` are isolated under `legacy-orphan:<account.id>` instead of deleted; they remain non-user-visible unless a future sync creates a proper access link through a real consent brand.

### Stage 5: account-transactions (incremental vs full)

- Stage 5 only processes accounts marked as `Resource.status=AVAILABLE` in the Stage 2 resources snapshot.
- Open Finance token resolution for account balance/transaction calls uses `UserAccountAccess.consentId` from the acting user workset, not an ownership field on `Account`.

Fresh/stale definition:

- `fresh`: `lastTransactionSync` < 6 days (UTC day).
- `stale`: no `lastTransactionSync` or >= 6 days.

Flow:

- If fresh: try `transactions-current`.
  - On error, fall back to full (`fallback_full`).
  - If empty, stay incremental (do not fall back to full).
- If stale: go straight to full.
- Full uses a 12-month window starting at `lastTransactionUpdate` (or 12 months ago if null).
- Full and fallback-full pagination is fail-fast per account when `links.next` repeats (cyclic pagination): the affected account fails immediately with telemetry context (`pageCount`, repeated URL), while other accounts in the same stage run continue.
- Itaú account transaction persistence has a provider-scoped alias guard for the specific `TRANSACAO_PROCESSANDO` <-> `TRANSACAO_EFETIVADA` drift observed on account credits. It only merges when the provider is Itaú and the account, amount, currency, direction, Open Finance type, normalized name, processing/settled status pair, and 48-hour window all match. The canonical row keeps its original `transactionId`, the merged data prefers the settled side, all observed provider IDs are stored in `Transaction.providerTransactionIds`, and `Transaction.providerDedupeKey` is populated for confirmed alias pairs. The `(accountDbId, providerDedupeKey)` unique index now DB-enforces this account-scoped dedupe boundary.

Cursor updates:

- `lastTransactionSync` always updates on success.
- `lastTransactionUpdate` only advances if newer transactions arrived and `shouldAdvanceCursor` approves.
- On account-level pagination failure, that account does not update cursors (`lastTransactionSync`/`lastTransactionUpdate`).

### Stages 6-8: credit-cards-details, bills, limits

- Syncs cards (details), bills, and limits.
- Credit card detail sync consumes the resources snapshot from Stage 2:
  1. Workset comes from `Resource.type=CREDIT_CARD_ACCOUNT` and `status=AVAILABLE`.
  2. Each card is hydrated through `/credit-cards-accounts/{id}` only when refresh is required by the same 7-day global details policy used for accounts.
  3. Payment methods are upserted/deleted from the per-ID response and are keyed by `(creditCardId, identificationNumber)`, because Open Finance `identificationNumber` values are only unique inside the owning card.
- Bills sync (`/credit-cards-accounts/{id}/bills`) uses bounded transient retry only in the sync path (`syncCreditCardBills`):
  1. Opt-in retry is enabled per call in stage 7 (not globally in `creditCardsApi` consumers).
  2. Retryable failures: HTTP `429`, HTTP `5xx`, and timeout/network transport errors.
  3. Non-retryable failures: other `4xx`/validation-like failures.
  4. Retry profile: up to 3 total attempts (initial + 2 retries) with exponential backoff + jitter (base 300 ms, cap 1,500 ms per inter-attempt delay).
  5. Exhausted retries remain non-fatal at pipeline level: the card increments stage failure and sync continues with the next card.
- Credit card Open Finance IDs (`creditCardAccountId`) are user-scoped, not globally unique. Public APIs and UI routes still expose/use these external IDs, but database relations for card-owned rows use internal `CreditCard.id`.
- Bills are keyed by `(creditCardId, billId)`, limits by `(creditCardId, identificationNumber)`, payment methods by `(creditCardId, identificationNumber)`, and card transactions by `(creditCardId, transactionId)`. These Open Finance identifiers are external/provider-scoped values, so duplicate strings can exist for different users/cards without sharing rows.
- Bill children (`CreditCardBillFinanceCharge`, `CreditCardBillPayment`) and transaction-to-bill links use the internal `CreditCardBill.id` foreign key. Public API serializers still expose the external `billId` string for compatibility.
- Bill ID reconciliation also starts here when new bills are created. See `Bill ID reconciliation (cross-stage)`.

### Stage 9: card-transactions (incremental vs full)

- Only cards with `Resource.status=AVAILABLE` are included in this stage workset.

Fresh/stale definition is the same (< 6 days).

Flow:

- If fresh: try `transactions-current`.
  - If empty and there are bills, try bills (mode `incremental_bills`).
  - If current errors, try bills; if still empty/error, fall back to full (`fallback_full`).
  - **Gap-detection override**: even when fresh, if the gap between `lastTransactionUpdate` and `today - freshnessDays` equals or exceeds `freshnessDays` (≥ freshnessDays, ≈12 days default), the sync is promoted to full (`effectiveFresh = false`) to recover transactions that prior syncs may have missed. This only applies to credit card transactions — account transactions are unaffected.
- If stale: go straight to full.
- Full uses a 12-month window starting at `lastTransactionUpdate` (or 12 months ago if null).
- Full and fallback-full pagination is fail-fast per card when `links.next` repeats (cyclic pagination): the affected card fails immediately with telemetry context (`pageCount`, repeated URL), while other cards in the same stage run continue.
- Full and fallback-full card transaction pages are buffered with a bounded persistence chunk size. Completed chunks may be persisted during pagination to cap memory usage; if pagination later fails (cyclic next-link, page-limit overrun, or provider/API error), the affected card still fails and cursor fields are not updated, while any already-flushed transaction rows remain available for future dedupe/idempotent replay.
- Credit-card persistence uses `CreditCardTransaction.providerDedupeKey` plus the unique index on `(creditCardId, providerDedupeKey)`. For Itaú cards, the key normalizes the observed `02A`/`02F` alias format by ignoring the alias marker and volatile suffix; for other institutions, the key remains the raw provider `transactionId`. `providerTransactionIds` stores all observed aliases. This prevents Itaú from creating two rows for the same internal card purchase when the same transaction appears first without a bill link and later with a bill link under a different external ID.

Cursor updates:

- `lastTransactionSync` always updates on success.
- `lastTransactionUpdate` only advances when at least one truly new transaction row was persisted, the latest transaction timestamp is newer, and `shouldAdvanceCursor` approves. Provider replays that only update/merge existing rows do not move the cursor.
- **Gap-recovery cursor**: when gap detection triggered a full sync but no transactions were returned (inactive card or empty API window), `lastTransactionUpdate` is advanced to `today - freshnessDays`. This closes the detected gap so the recovery doesn't re-fire on the next run and exhaust the 8/month historical quota.
- This stage also runs placeholder-based Bill ID reconciliation. See `Bill ID reconciliation (cross-stage)`.

## Bill ID reconciliation (cross-stage)

In Open Finance, the bills endpoint (`/bills`) only returns a bill after it is closed.
This creates a timing gap: in some institutions, the credit card transactions endpoint (`/credit-cards-accounts/.../transactions`) already returns a `billId` before that bill exists in our local `CreditCardBill` table.

The `billId` column in `CreditCardTransaction` stores the external Open Finance bill identifier. The database relation uses `creditCardBillId -> CreditCardBill.id`, and transaction ownership uses `creditCardId -> CreditCard.id`, so relation updates are scoped to the internal card row.
Because of that, we keep every provider `billId` signal separately from the internal relation and only set `creditCardBillId` when the bill exists for the same internal card.

To avoid losing this early signal, we use `billIdPlaceholder`:

- `billIdPlaceholder` stores the API `billId` even when the bill does not yet exist in the bills table.
- `billId` is set only for a bill that exists for the same internal `creditCardId`.
- `creditCardBillId` is the internal nullable relation to the matched `CreditCardBill.id`.

Reconciliation happens through two complementary paths:

1. Bill-transactions reconciliation (after new bills sync, stages 6-8):
   - When new bills are created during `/bills` sync, we fetch `/bills/{billId}/transactions` for those new bills.
   - Before calling the provider, we apply an internal due-date guard: only bills with `dueDate` within the last 40 Brazil-local calendar days (inclusive cutoff) are eligible for reconciliation fetch when the persisted due date is known.
   - Out-of-window bills are skipped in best-effort mode with an internal `console.info` event (reason + card + skipped count + cutoff) and without Sentry capture, to avoid expected `422 outside the transaction query limit` noise.
   - Using that response, we reconcile by `transactionId` and fill both external `billId` and internal `creditCardBillId` even when `billIdPlaceholder` was null (common in some institutions).

2. Placeholder-based reconciliation (after transaction sync, stage 9):
   - After syncing transactions, we look for rows owned by the internal `creditCardId` with `billId = null` and a known `billIdPlaceholder`.
   - When the matching bill already exists in `CreditCardBill` for the same internal card, we promote `billIdPlaceholder` into `billId` and set `creditCardBillId`.

This process is idempotent and only updates bill-identification fields, without overwriting other transaction data.

Operational repair helper:

- `npm run db:repair-itau-account-transaction-aliases -- --user <user-id-or-email>` runs a dry-run Itaú-only account duplicate audit. Use `--all-itau-users` to report global scope. Apply mode requires `--apply --yes`, preserves the canonical transaction ID, moves category metadata only when the canonical unified row has no category and the duplicate has one, skips duplicate rows with splits/settlements or accounts shared by more than one user, deletes only safe duplicate account/unified rows inside a per-pair transaction, and requests monthly financial snapshot rebuilds for affected periods that already have snapshots.
- `npm run db:repair-itau-bill-payment-artifacts -- --user <user-id-or-email>` runs a dry-run Itaú-only audit for persisted bill-total/payment artifacts that still have `UnifiedTransactions.isBillPayment=false`. Use `--all-itau-users` for global scope. Apply mode requires `--apply --yes`, updates confirmed candidates to `isBillPayment=true` without deleting rows, reports grouped counts by user/month/source/direction plus skipped ambiguous rows, and requests monthly financial snapshot rebuilds for affected periods that already have snapshots.
- `npm run db:repair-itau-credit-card-duplicates -- --user <user-id-or-email>` runs a dry-run Itaú-only card duplicate audit and backfill preview. The script detects Itaú via `isItauProvider`, picks the canonical row by preferring bill-linked rows (`billId` / `creditCardBillId`) and then oldest `createdAt`, moves category metadata only when the canonical unified row has no category and the duplicate has one, deletes duplicate card/unified rows only when they have no splits or settlements, counts skipped split/settlement rows in `skippedForManualHandling`, and requests monthly (`granularity=MONTH`) financial snapshot rebuilds with `reason="manual_backfill"` when affected snapshots already exist. Add `--apply --yes` only after reviewing the dry-run JSON.
- `npm run open-finance:audit-scoped-external-ids -- [--user <user-id-or-email>] [--card <creditCardAccountId>]` runs a dry-run audit for external bill/payment-method/limit ID collisions across cards. Collision detection is global; `--user` and `--card` only restrict which affected cards are printed and reset in `--apply` mode.
- Before deploying the scoped-ID migration, run `npm run open-finance:audit-scoped-external-ids --` as a dry-run and expect no unresolved collisions. The migration hard-fails if existing card-owned rows cannot be backfilled to internal `CreditCard.id`, so the dry-run must be clean before rollout.
- The cross-user card identity integration spec (`src/open-finance/credit-card-identity.db.test.ts`) is opt-in and requires `RUN_DB_TESTS=true` plus a reachable `DATABASE_URL`; run it against an isolated database before rollout because default offline Jest runs intentionally skip DB-backed tests.
- Deploy the scoped-ID migration during a maintenance window when large `CreditCardTransaction` tables may exist, because the backfill and `SET NOT NULL` constraints run inside the migration transaction and can block writes while PostgreSQL updates/validates rows.
- Add `--apply --yes` only after the scoped-ID migration is deployed; apply mode resets affected card freshness/cursors (`detailsSyncedAt`, `lastTransactionUpdate`, `lastTransactionSync`) so a following `npm run sync:user <id|email>` can rebuild the corrupted card data from Open Finance.

### Stage 10: unified

- Generates unified transactions without categories (`syncNewUnifiedTransactionsWithoutCategories`).
- Incremental projection selects account and credit-card candidates in the database with `NOT EXISTS` against `UnifiedTransactions` instead of sending large `notIn` exclusion lists from the app.
- Insert remains protected by the unique key on `(userId, sourceType, transactionId)` plus `createMany({ skipDuplicates: true })`, so concurrent sync attempts stay idempotent.
- Bill-payment exclusion stays centralized in `src/lib/bill-payment-identifier.ts` through `isBillPayment`. The default detector still applies global rules only; the unified sync path now passes an Itaú provider scope derived from the transaction bank/organization name so Itaú-specific credit-card bill totals and account-side card-payment aliases are marked as bill payments before categorization.
- `processBillPayments` accepts `providerScopeByTransactionId` using `sourceType:transactionId` composite keys; sync emits the count-only structured log `bill_payment_detection_itau_candidates_marked` when provider-scoped Itaú candidates are marked.

### Stage 11: categorization-enqueued

- Enqueues the `transaction/categorize.requested` event.
- Keeps `SyncJob.status = RUNNING` while categorization runs asynchronously.
- `SyncJob` only transitions to:
  - `SUCCESS` when pending eligible uncategorized transactions reaches `0` and there is no degraded zero-resource marker in `meta`;
  - `ERROR` with `meta.syncFailureReason=AUTHORISED_CONSENT_WITH_ZERO_RESOURCES` when the run had authorized consents but no usable account/card resources (`resourcesAvailableAccounts=0`, `resourcesAvailableCards=0`, `accountsTotalForWork=0`, `creditCardsTotalForWork=0`);
  - `ERROR` when categorization exhausts retries or fanout pagination cap is reached.
- The degraded zero-resource signal is detected in the pipeline and persisted in internal `meta` diagnostics (`degradedAuthorisedZeroResourcesDetected`, `degradedAuthorisedZeroResources*` counters + bounded consent sample) before finalization.
- Finalization checks both fallback signals: `degradedAuthorisedZeroResourcesDetected === true` or `syncFailureReason === "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES"`.
- Public sync status responses keep `degradedAuthorisedZeroResourcesDetected` and consent ID samples internal-only, while exposing safe counters/timestamps plus:
  - `failureCode=AUTHORIZED_CONSENT_ZERO_RESOURCES` (preferred public-safe code)
  - `syncFailureReason=AUTHORISED_CONSENT_WITH_ZERO_RESOURCES` (legacy compatibility)
- On terminalization (`SUCCESS` or `ERROR`), if `meta.consentReplayRequested === true`, the system attempts exactly one follow-up enqueue via `enqueueSyncJob`.
  - The existing `dedupeKey=userId:sync` still bounds concurrent runs.
  - When a new run is created/reset, `enqueueSyncJob` clears job `meta` to `{}`, consuming the replay flag.
- Replay is also checked in the `open-finance-sync-user` fatal catch path:
  - if `syncUserPipeline` throws before categorization finalization, the function marks the job as `ERROR` and then performs the same best-effort replay check based on `meta.consentReplayRequested`.

## lastTransactionSync x lastTransactionUpdate

- `lastTransactionSync`: marks when the sync for that account/card ran successfully, even with no new transactions.
- `lastTransactionUpdate`: marks the most recent persisted transaction date; only advances when newer transactions arrive.

## Errors and resilience

- Stage errors are recorded in `meta.stepErrors` and sent to Sentry.
- Fatal errors (e.g., user without CPF) end the job as `ERROR`.
- Non-fatal errors in a stage do not prevent later stages from running.

## Frontend progress bar

See [`../frontend/sync-open-finance-progress-bar.md`](../frontend/sync-open-finance-progress-bar.md) for the full frontend behavior, including:

- backend stage to frontend label mapping;
- projected progress rules for `categorization-enqueued`;
- polling lifecycle in `useSyncJob`.

## SyncJob state and progress semantics

See [`./sync-job-state-and-progress.md`](./sync-job-state-and-progress.md) for:

- SyncJob columns and field semantics;
- mode transitions (`AUTO`, `INCREMENTAL`, `FULL`).
