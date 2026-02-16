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
    P1 --> P2["accounts-details"]
    P2 --> P3["accounts-balance"]
    P3 --> P4["account-transactions<br>current(7d) OR full(12m)"]
    P4 --> P5["credit-cards-details"]
    P5 --> P6["bills"]
    P6 --> P7["credit-cards-limits"]
    P7 --> P8["card-transactions<br>current(7d) OR bills fallback(30d) OR full(12m)"]
    P8 --> P9["unified"]
    P9 --> P10["categorization-enqueued<br>`transaction/
  categorize.requested`<br>SyncJob SUCCESS"]

    %% Erros fatais (ex.: sem CPF) e falhas ao publicar evento marcam ERROR
    P -->|fatal| PX["SyncJob ERROR + Sentry"]

    style P10 fill:#c1f1c1,stroke:#2f8f2f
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

## syncUserPipeline x sync-steps

- `syncUserPipeline` **orchestrates** the stages: calls each sync function in order, updates `SyncJob` (status, step, progress), and handles errors.
- `sync-steps.ts` **implements** the logic for each stage (consents, accounts, balances, transactions, cards, bills, limits).
- `syncUserPipeline` runs **once per job** and, inside each stage, the corresponding function loops over accounts/cards from **all active consents**.
- In other words, **each stage is global to the user**, and inside the stage it iterates over consents/accounts/cards as applicable.

## Inngest event and orchestration

- The Inngest function `open-finance-sync-user` consumes the `open-finance/sync.requested` event.
- Concurrency: 1 per `userId`. Retries: 2.
- It only sets Sentry tags and calls `syncUserPipeline`.

## Pipeline: stages and order

`syncUserPipeline` updates the SyncJob with status, stage, and progress. The order is fixed:

1. `consents`
2. `accounts-details`
3. `accounts-balance`
4. `account-transactions`
5. `credit-cards-details`
6. `bills`
7. `credit-cards-limits`
8. `card-transactions`
9. `unified`
10. `categorization-enqueued`

At the end, it marks the SyncJob as `SUCCESS`.

### Stage 1: consents

- Runs `syncConsentsForUser` and filters approved consents (`AUTHORISED`).
- If the user has no CPF, the sync aborts (fatal error) and the job becomes `ERROR`.

### Stages 2-3: accounts-details and accounts-balance

- Fetches accounts via Open Finance (when permitted) and upserts in the DB.
- Updates balances for existing accounts.

#### Listing-link fallback (LINK_NAO_ENCONTRADO)

Some consents return `LINK_NAO_ENCONTRADO` for the accounts listing endpoint, even though
`/resources` shows available ACCOUNT resources. When that happens, the sync does a
resource-based fallback:

1. Call `/resources` to get ACCOUNT ids.
2. For each id already present in the DB, update `consentId` to the current consent.
3. Try `/accounts/{id}` and update only the fields that are returned (partial update),
   keeping existing DB values for fields that are missing.

If the detail endpoint is also unavailable, the sync only updates `consentId` and proceeds
with the existing record. The fallback cannot create a brand-new Account because the
resource response does not include all required fields.

### Stage 4: account-transactions (incremental vs full)

Fresh/stale definition:

- `fresh`: `lastTransactionSync` < 6 days (UTC day).
- `stale`: no `lastTransactionSync` or >= 6 days.

Flow:

- If fresh: try `transactions-current`.
  - On error, fall back to full (`fallback_full`).
  - If empty, stay incremental (do not fall back to full).
- If stale: go straight to full.
- Full uses a 12-month window starting at `lastTransactionUpdate` (or 12 months ago if null).

Cursor updates:

- `lastTransactionSync` always updates on success.
- `lastTransactionUpdate` only advances if newer transactions arrived and `shouldAdvanceCursor` approves.

### Stages 5-7: credit-cards-details, bills, limits

- Syncs cards (details), bills, and limits.
- Bill ID reconciliation also starts here when new bills are created. See `Bill ID reconciliation (cross-stage)`.

#### Listing-link fallback (LINK_NAO_ENCONTRADO)

The credit-card pipeline applies the same fallback strategy when the credit-card listing
endpoint fails with `LINK_NAO_ENCONTRADO`:

1. Call `/resources` to get CREDIT_CARD_ACCOUNT ids.
2. For each id already present in the DB, update `consentId` to the current consent.
3. Try `/credit-cards-accounts/{id}` and update only the fields returned (partial update),
   keeping existing DB values for missing fields.

As with accounts, the fallback cannot create new CreditCard records if the list endpoint is
unavailable, because `/resources` does not provide full card details.

### Stage 8: card-transactions (incremental vs full)

Fresh/stale definition is the same (< 6 days).

Flow:

- If fresh: try `transactions-current`.
  - If empty and there are bills, try bills (mode `incremental_bills`).
  - If current errors, try bills; if still empty/error, fall back to full (`fallback_full`).
- If stale: go straight to full.
- Full uses a 12-month window starting at `lastTransactionUpdate` (or 12 months ago if null).

Cursor updates:

- `lastTransactionSync` always updates on success.
- `lastTransactionUpdate` only advances if newer transactions arrived and `shouldAdvanceCursor` approves.
- This stage also runs placeholder-based Bill ID reconciliation. See `Bill ID reconciliation (cross-stage)`.

## Bill ID reconciliation (cross-stage)

In Open Finance, the bills endpoint (`/bills`) only returns a bill after it is closed.
This creates a timing gap: in some institutions, the credit card transactions endpoint (`/credit-cards-accounts/.../transactions`) already returns a `billId` before that bill exists in our local `CreditCardBill` table.

The `billId` column in `CreditCardTransaction` references `CreditCardBill.billId` (database relation).
Because of that, we cannot persist every `billId` received from the API while the corresponding bill does not yet exist locally.

To avoid losing this early signal, we use `billIdPlaceholder`:

- `billIdPlaceholder` stores the API `billId` even when the bill does not yet exist in the bills table.
- `billId` is only set when that `billId` already exists in `CreditCardBill`.

Reconciliation happens through two complementary paths:

1. Bill-transactions reconciliation (after new bills sync, stages 5-7):
   - When new bills are created during `/bills` sync, we fetch `/bills/{billId}/transactions` for those new bills.
   - Using that response, we reconcile by `transactionId` and fill `billId` even when `billIdPlaceholder` was null (common in some institutions).

2. Placeholder-based reconciliation (after transaction sync, stage 8):
   - After syncing transactions, we look for rows with `billId = null` and a known `billIdPlaceholder`.
   - When the matching bill already exists in `CreditCardBill`, we promote `billIdPlaceholder` into `billId`.

This process is idempotent and only updates bill-identification fields, without overwriting other transaction data.

### Stage 9: unified

- Generates unified transactions without categories (`syncNewUnifiedTransactionsWithoutCategories`).

### Stage 10: categorization-enqueued

- Enqueues the `transaction/categorize.requested` event.
- Keeps `SyncJob.status = RUNNING` while categorization runs asynchronously.
- `SyncJob` only transitions to:
  - `SUCCESS` when pending eligible uncategorized transactions reaches `0`;
  - `ERROR` when categorization exhausts retries or fanout pagination cap is reached.

## Frontend progress bar

- The frontend uses the `useSyncJob` hook, which starts the sync via `POST /api/open-finance/sync`.
- The hook polls every 2s at `GET /api/open-finance/sync/:jobId` to read `status`, `step`, and `progressPct`.
- The `progressPct` field is set by the backend at each stage. Values come from the `STEP_PROGRESS` map in `syncUserPipeline`.
- At `categorization-enqueued`, the API projects progress based on remaining uncategorized transactions for the user:
  - while pending categorization exists and job is `RUNNING`, progress is projected in the final range `61..99`;
  - completion (`SUCCESS` + `100%`) is only returned when pending categorization reaches `0`.
  - terminal `ERROR` is returned when retries are exhausted or fanout cap is reached.
- Polling stops when the projected status becomes `SUCCESS/ERROR/CANCELED`.

## Backfill runbook (legacy inconsistent jobs)

Use this query to identify legacy records with inconsistent success:

```sql
WITH pending AS (
  SELECT
    ut."userId",
    COUNT(*)::int AS remaining
  FROM "UnifiedTransactions" ut
  WHERE ut.category IS NULL
    AND ut."isInvestment" = false
    AND ut."sameHolder" = false
    AND ut."isBillPayment" = false
  GROUP BY ut."userId"
)
SELECT sj.id, sj."userId", pending.remaining
FROM "SyncJob" sj
JOIN pending ON pending."userId" = sj."userId"
WHERE sj.status = 'SUCCESS'
  AND sj.step = 'categorization-enqueued'
  AND pending.remaining > 0;
```

Apply backfill update:

```sql
WITH pending AS (
  SELECT
    ut."userId",
    COUNT(*)::int AS remaining
  FROM "UnifiedTransactions" ut
  WHERE ut.category IS NULL
    AND ut."isInvestment" = false
    AND ut."sameHolder" = false
    AND ut."isBillPayment" = false
  GROUP BY ut."userId"
)
UPDATE "SyncJob" sj
SET
  status = 'ERROR',
  "progressPct" = 100,
  message = 'A categorização das transações falhou. Tente sincronizar novamente.',
  error = 'A categorização das transações falhou. Tente sincronizar novamente.',
  "finishedAt" = COALESCE(sj."finishedAt", NOW()),
  meta = COALESCE(sj.meta, '{}'::jsonb) || jsonb_build_object(
    'categorizationRetriesExhausted', true,
    'categorizationFailureReason', 'legacy_backfill_inconsistent_success',
    'categorizationFailedAt', NOW()::text,
    'categorizationRemainingAfterRetries', pending.remaining
  )
FROM pending
WHERE sj."userId" = pending."userId"
  AND sj.status = 'SUCCESS'
  AND sj.step = 'categorization-enqueued'
  AND pending.remaining > 0;
```

## lastTransactionSync x lastTransactionUpdate

- `lastTransactionSync`: marks when the sync for that account/card ran successfully, even with no new transactions.
- `lastTransactionUpdate`: marks the most recent persisted transaction date; only advances when newer transactions arrive.

## SyncJob: variables and database columns

SyncJob is the entity that controls the sync execution. Key fields:

- `id`: job identifier.
- `userId`: target user.
- `status`: `PENDING`, `RUNNING`, `SUCCESS`, `ERROR` (or `CANCELED`).
- `step`: current pipeline stage (string).
- `progressPct`: percentage displayed in the frontend.
- `mode`: `AUTO`, `INCREMENTAL`, or `FULL`.
- `trigger`: `CLIENT`, `CRON`, or `SCRIPT`.
- `dedupeKey`: unique key (`userId:sync`) to prevent concurrent jobs.
- `message`: status message (e.g. "Sync started").
- `error`: fatal error message.
- `meta`: json with per-stage info (e.g., counters, fallbacks, stepErrors).
- `startedAt` / `finishedAt`: start/end timestamps.
- `createdAt` / `updatedAt`: Prisma audit fields.

## Job mode (AUTO/INCREMENTAL/FULL)

- The SyncJob starts in `AUTO`.
- During the pipeline, if any transaction stage uses full/fallback_full, the observed mode becomes `FULL`.
- Otherwise it stays `INCREMENTAL`.

## Errors and resilience

- Stage errors are recorded in `meta.stepErrors` and sent to Sentry.
- Fatal errors (e.g., user without CPF) end the job as `ERROR`.
- Non-fatal errors in a stage do not prevent later stages from running.
