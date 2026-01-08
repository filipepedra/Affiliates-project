# Add fallback to bill transactions when current is empty

This ExecPlan is a living document maintained per `.agents/PLANS.md`. Update every section as work proceeds.

## Purpose / Big Picture

Some issuers (e.g., BANCO DO BRASIL S/A) do not return recent credit card purchases in `/credit-card/accounts/{id}/transactions-current`; they only expose them once a bill ID exists via `/bills/{billId}/transactions` (or `/transactions`). Today our daily sync looks only at the `transactions-current` endpoint, so new purchases from these issuers are never ingested. After this change, the sync will fall back to fetching transactions from the latest bill(s) when `transactions-current` returns no new rows, ensuring we ingest those purchases and keep user spending up to date.

## Progress

- [x] (2025-11-24 14:00Z) Captured problem statement and goal; reviewed cron sync flow and API helpers.
- [x] (2025-11-24 14:35Z) Implemented bill-transactions fallback in `src/lib/cron-sync.ts` with deduping and logging.
- [x] (2025-11-24 14:45Z) Ran `npm run lint`; command failed due to pre-existing lint errors unrelated to this change (see CLI output).
- [x] (2025-11-24 14:55Z) Added aggregate transaction count logs for accounts vs credit cards in sync summary and simplified the main completion message to avoid repeating those totals.
- [x] (2025-11-24 15:05Z) Wrapped the aggregate-total log in a bordered block (with `┌─┐`/`└─┘`) so it stands out in the sync-all log stream.
- [x] (2025-11-24 15:15Z) Extended the bordered block to cover the entire summary message so the frame starts at “🎉 Sync completed…” and ends after the totals line.

## Surprises & Discoveries

- Observation: `npm run lint` currently fails with numerous existing prettier/type errors across unrelated files; change in `cron-sync.ts` compiles but lint baseline is not clean.
  Evidence: CLI output from 2025-11-24 lint run shows errors in `src/app/admin/sync-all/page.tsx`, `src/app/api/assistant/generate-analysis/route.ts`, etc.

## Decision Log

- Decision: Use bill-level transactions as fallback only when `transactions-current` returns zero new transactions for a card; reuse already-fetched bill IDs to avoid extra listing calls.
  Rationale: Minimizes extra API traffic while covering issuers that leave `transactions-current` empty.
  Date/Author: 2025-11-24 / Codex

## Outcomes & Retrospective

- Pending.

## Context and Orientation

Daily sync lives in `src/lib/cron-sync.ts`. Credit card logic currently: fetch bills via `creditCardsApi.getBills`, create them in DB, then fetch `getCurrentTransactions`, filter by `lastTransactionUpdate`, map, and insert with `prisma.creditCardTransaction.createMany`. If no transactions are returned, it simply logs "No new transactions" and stops. API helper `creditCardsApi.getBillTransactions` in `src/open-finance/api.ts` can fetch transactions for a specific bill ID. `creditCard.billIds` from the DB and `creditCardBillsData` from Celcoin give us bill IDs to use.

## Plan of Work

Describe edits concretely so a new contributor can follow:

1. Update `src/lib/cron-sync.ts` credit card sync block: after filtering `transactions-current`, if no new transactions are found, fetch transactions for relevant bills using `creditCardsApi.getBillTransactions` (prefer the freshly fetched `creditCardBillsData` list; fall back to the existing `billIds` if needed). Combine results and filter by `lastTransactionUpdate` the same way.
2. Reuse existing mapping logic to build `openFinanceCreditCardTransactions`; ensure `billId` is set from the bill being fetched and `billIdPlaceholder` remains populated. Deduplicate by `transactionId` before insert to avoid duplicates across multiple bills.
3. Keep logging explicit: note when the fallback path is used and how many transactions were ingested.
4. Maintain updates to `lastTransactionUpdate` when any transactions (either path) are inserted. Keep the non-transaction path logging if still zero after fallback.

## Concrete Steps

- Edit `src/lib/cron-sync.ts` as described in Plan of Work using `apply_patch`.
- Run `npm run lint` from repo root to ensure types/format (if time permits) and note results.

## Validation and Acceptance

Acceptance: Running the daily sync (or invoking the credit card branch manually) against an issuer that leaves `transactions-current` empty should ingest transactions from `/bills/{billId}/transactions`. Evidence can be checked by inserting a mocked or real account where Celcoin returns transactions only via bill endpoint; after running sync, new rows appear in `creditCardTransaction` table and `lastTransactionUpdate` updates. `npm run lint` should pass.

## Idempotence and Recovery

Fallback only runs when no current transactions were ingested, and inserts use `createMany` with `skipDuplicates`, so rerunning is safe. If a bill fetch fails mid-way, the token cleanup still runs; rerun the sync after resolving API issues. Logging differentiates fallback vs. normal path for easier troubleshooting.

## Artifacts and Notes

- None yet.

## Interfaces and Dependencies

- Use existing `creditCardsApi.getBillTransactions(consentId, creditCardAccountId, billId)` from `src/open-finance/api.ts`.
- Continue to map fields to `prisma.creditCardTransaction` as currently done. Ensure deduplication by `transactionId` before `createMany`.
