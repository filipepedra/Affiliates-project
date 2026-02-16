# Overview

This document explains the Open Finance sync flow end to end: how sync jobs are enqueued, how the Inngest handler (`Open Finance Sync User`) receives events, and how `syncUserPipeline` orchestrates step functions from `sync-steps.ts`. It also clarifies the role of `lastTransactionSync` and `lastTransactionUpdate`, the stale vs fresh decision rule, and when the system uses incremental vs full transaction sync for accounts and credit cards (including fallback paths and telemetry). Finally, it documents consent filtering rules (`AUTHORISED` only, with a status date cutoff) that gate which consents proceed through the pipeline.

# Mermaid diagram

```mermaid
flowchart TD
    %% Entry points
    subgraph Home["1) Home (botão sync)"]
      H1["POST /api/open-finance/sync<br>trigger=CLIENT"]
    end
    subgraph Cron["2) Cron job diário"]
      C1["GET /api/cron/sync-open-finance<br>(CRON_SECRET)"]
      C2["enqueueDailyOpenFinanceSync"]
      C3{"para cada user com consent AUTHORIZED<br>trigger=CRON"}
      C1 --> C2 --> C3
    end
    subgraph Script["3) Script local"]
      S1["npm run sync:user <id|email><br>trigger=SCRIPT"]
    end
    %% Shared enqueue + event (fora dos subgraphs)
    H1 --> SJ
    C3 --> SJ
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
# Job Creation

- Inngest job creation/enqueueing is done by calls to `enqueueSyncJob`, which send `inngest.send({ name: "open-finance/sync.requested", ... })`. These calls happen in three places:
- `enqueueDailyOpenFinanceSync` (cron) - enqueues for each authorized user.
- `POST /api/open-finance/sync` (HTTP route called by the app) - enqueues for the logged-in user.
- `scripts/sync-user-data.ts` (enqueue mode, without `--inline`) - enqueues for the user passed via CLI.

The consumer of this event is the Inngest `syncUser` function (defined in `src/inngest/functions/sync-user.ts` via `inngest.createFunction`), which actually runs `syncUserPipeline`.

# OpenFinanceSyncUser

"Open Finance Sync User" is the Inngest function registered for the `open-finance/sync.requested` event. When Inngest delivers the event, this function:

1. Extracts `jobId`, `userId`, `mode`, `trigger`.
2. Sets Sentry tags and applies concurrency rules (1 per `userId`, retries).
3. Calls `syncUserPipeline` passing those parameters.

In other words, "Open Finance Sync User" is the wrapper/event handler; the real synchronization work (consents, accounts, transactions, unified, categorization) happens inside `syncUserPipeline`. The function just bridges the incoming event to the pipeline with observability and execution control.

# SyncUserPipeline

1. `syncUserPipeline` checks consents.
2. It fetches Open Finance data for each consent.
3. It generates `unifiedTransactions`.

# SyncUserPipeline vs syncSteps

`syncUserPipeline` orchestrates the steps by calling functions already implemented and exported by `sync-steps.ts`. In other words, `sync-steps.ts` contains each step's logic (consents, accounts, transactions, etc.), and `syncUserPipeline` only calls these functions in the correct order, updating `SyncJob` and handling status/errors.

**syncUserPipeline** -> Sequence and orchestration of Open Finance functions

**syncSteps** -> Function definitions

# lastTransactionUpdate vs lastTransactionSync

Columns present in `Transaction` (account transactions) and `creditCardTransactions` (credit card transactions).

**lastTransactionSync** -> records the last time sync ran for the card/account, even when no new transactions are returned.

**lastTransactionUpdate** -> advances only when a newer transaction arrives than the previous cursor.

**lastTransactionUpdate (per account/card):**

- Stores the timestamp of the most recent transaction we have already persisted.
- Used to decide if we are "stale" (>30 days) and whether we can advance the cursor (it only advances if newer transactions arrived and `shouldAdvanceCursor` approves).

**lastTransactionSync**

- Marks "when we last synced" (regardless of whether new transactions were returned).
- Updated on every successful run for that account/card.

# Stale vs Fresh

In this doc's context, "stale" means "outside the freshness window" used to decide whether to use incremental or full sync. In the current code, stale = empty `lastTransactionSync` or >= 6 days ago (UTC day), and "fresh" is < 6 days (UTC day). When stale, it goes directly to the full path.

# Full vs Incremental

## Accounts (`syncAccountTransactions`)

1. If fresh (last sync < 6 days):
    - Tries the incremental endpoint: `.../accounts/{accountId}/transactions-current`.
    - Fallback: if this call fails (error) or returns no data, it falls back to the full path (marks `fallback_full` mode).
2. If stale or without `lastTransactionSync`:
    - Goes directly to the full path.
3. Full path (or `fallback_full`):
    - Uses paginated `getTransactions` with a 12-month window from `lastTransactionUpdate` (or 12 months ago if null) up to today.
    - Always updates `lastTransactionSync`; `lastTransactionUpdate` advances only if newer transactions were returned.
4. Telemetry:
    - Per account, records `incremental`, `full`, or `fallback_full`.
    - Job `mode` becomes `FULL` if any stage used full/fallback; otherwise, `INCREMENTAL`.

## Credit Cards (`syncCreditCardTransactions`)

1. If fresh (< 6 days):
    - Tries `.../credit-cards-accounts/{id}/transactions-current`.
    - If it returns empty and there are bills, tries bills: `.../accounts/{id}/bills/{billId}/transactions` (mode `incremental_bills`).
    - Fallback on current endpoint error: tries bills; if still empty/error, falls back to full (marks `fallback_full`).
2. If stale or without `lastTransactionSync`:
    - Goes directly to full.
3. Full path (or `fallback_full`):
    - Uses paginated `getAllTransactions` with a 12-month window from `lastTransactionUpdate` (or 12 months ago if null) up to today.
4. Telemetry:
    - Per card, records `incremental`, `incremental_bills`, `full`, or `fallback_full`, and annotates fallbacks in metadata.
    - Job `mode` is updated to `FULL` if any card falls into full/fallback; otherwise it remains `INCREMENTAL`.

# Filtered Consents

Consent sync ignores consents with `statusUpdateDateTime` earlier than 2025-07-15 and only considers `AUTHORISED` consents to continue the flow. It is worth reflecting this in the text if relevant. File: `src/open-finance/sync-steps.ts`.
