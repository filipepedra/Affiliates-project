# Reconcile credit card bill IDs for existing transactions

This plan is a living document. The sections `Progress`, `Surprises & Discoveries`, `Decision Log`, and `Outcomes & Retrospective` must be kept up to date as work proceeds.

This plan must be maintained according to `./.agents/PLANS.md`.

## Purpose / Big Picture

Users will no longer see old credit card transactions stuck without a bill ID after the invoice closes. The sync pipeline will still insert new transactions in bulk, but it will also reconcile bill IDs for existing rows that were created before the bill ID was known. A one-off backfill script will repair historical data so past transactions are updated too. Success is observable by running a sync for a card that has an invoice close after initial ingestion and seeing the previously null bill ID populate, and by running the backfill script and seeing it update existing rows.

## Progress

- [ ] (2026-01-20 00:00Z) Review current credit card sync transaction flow in `src/open-finance/sync-steps.ts` and identify insertion/update points for bill ID reconciliation.
- [ ] (2026-01-20 00:00Z) Implement post-insert reconciliation in `syncCreditCardTransactions` to update bill ID fields only when previously null and now provided.
- [ ] (2026-01-20 00:00Z) Add one-off backfill script under `scripts/` to reconcile historical bill IDs within Open Finance limits.
- [ ] (2026-01-20 00:00Z) Add/adjust tests covering the reconciliation behavior.
- [ ] (2026-01-20 00:00Z) Update documentation to describe the reconciliation step and backfill.
- [ ] (2026-01-20 00:00Z) Run tests and validate behavior manually where feasible.

## Surprises & Discoveries

- Observation: (none yet)
  Evidence: (none yet)

## Decision Log

- Decision: Keep bulk inserts with `skipDuplicates: true` and add a targeted reconciliation step for bill IDs only.
  Rationale: This fixes the bug while preserving current insert performance and semantics.
  Date/Author: 2026-01-20 / Codex

- Decision: Provide a one-off backfill script rather than baking historical repair into the live sync pipeline.
  Rationale: Limits runtime impact and allows controlled, rate-limit-aware remediation.
  Date/Author: 2026-01-20 / Codex

- Decision: Reconcile only when `billId`/`billIdPlaceholder` was null and the API now provides a value.
  Rationale: Avoids unintended updates of existing non-null bill IDs and minimizes change scope.
  Date/Author: 2026-01-20 / Codex

- Decision: Update `docs/backend/sync-open-finance-data.md` and reference the Open Finance limits doc when describing backfill.
  Rationale: Keeps operational guidance accurate and aligned with rate-limit constraints.
  Date/Author: 2026-01-20 / Codex

## Outcomes & Retrospective

- (to be completed after implementation)

## Context and Orientation

The Open Finance sync pipeline lives in `src/open-finance/sync-steps.ts`, with `syncCreditCardTransactions` handling the ingestion of credit card transactions. Each transaction can reference a bill ID; if the bill does not yet exist when the transaction is first ingested, the code stores a `billIdPlaceholder` for later reconciliation. Today, the pipeline inserts transactions in bulk and skips duplicates, which prevents updating existing rows when the bill ID becomes available later. The sync pipeline is invoked from `src/open-finance/syncUserPipeline.ts` and feeds downstream unified transaction processing.

Credit card bill limits and date windows are documented in `docs/open-finance/open-finance-transactions.md`. General Open Finance sync documentation is in `docs/backend/sync-open-finance-data.md`. Scripts live under `scripts/` and are executed via `npm run <script>` or `tsx` as configured in the repository.

A “reconciliation step” in this plan means a targeted database update that only fills missing bill ID fields on existing rows. A “backfill script” means a one-off, operator-invoked script that iterates through historical data sources permitted by Open Finance quotas and updates missing bill IDs.

## Plan of Work

### Code

First, update `src/open-finance/sync-steps.ts` inside `syncCreditCardTransactions`. After the bulk insert that uses `skipDuplicates: true`, add a reconciliation phase that looks at the just-fetched API transactions and updates existing `CreditCardTransaction` rows only if `billId` (and/or `billIdPlaceholder`) is currently null and the API now provides a bill ID that is known to exist in the database. The update should be narrow: only bill ID fields, no other transaction fields. This should happen per card batch to avoid cross-user updates, and it must be idempotent if re-run.

Second, create a one-off script under `scripts/` that runs the same reconciliation logic for historical data. It should respect the existing Open Finance date windows and limits described in `docs/open-finance/open-finance-transactions.md`, and reuse existing API helpers to fetch bill transactions. The script should accept a user identifier or consent/card scope (matching existing script conventions) and log how many rows were updated. The script should be safe to run multiple times.

Third, update tests in `src/open-finance/sync-steps.test.ts` (or a new focused test file if needed) to cover the scenario where a transaction is first created with a null bill ID and later reconciled to a non-null value. The test should verify that only bill ID fields change on existing rows and that the reconciliation does not overwrite other fields.

Fourth, update documentation: add a note to `docs/backend/sync-open-finance-data.md` describing the post-insert reconciliation step and when it runs, and mention the backfill script and its relationship to Open Finance limits. If needed, reference `docs/open-finance/open-finance-transactions.md` for the allowable historical windows.

### Product Analytics (optional)

No new analytics events are required for this change.

### Logs

- Sentry: capture unexpected errors during reconciliation or backfill execution with context of the card/account and bill ID counts, excluding PII.
- Logs: write informational logs for reconciliation counts and backfill progress, in English, matching existing logging style.

## Diagram

The implementation follows this flow:

    flowchart TD
      A[Sync starts] --> B[Fetch transactions from Open Finance]
      B --> C[Bulk insert with skipDuplicates=true]
      C --> D[Collect existing tx where billId was null and now provided]
      D --> E[Update only billId/billIdPlaceholder on existing rows]
      E --> F[Sync completes]

      subgraph backfill_one_off[Backfill one-off script]
        G[Backfill starts] --> H[Fetch historical transactions within allowed windows]
        H --> I[Identify existing tx with billId null]
        I --> J[Update billId/billIdPlaceholder when now available]
        J --> K[Backfill completes]
      end

## Figma (optional)

No Figma references.

## Concrete Steps

All commands are run from the repository root: `/Users/thomaspatriciomachado/Github/worktrees/bill-id-fix`.

1) Inspect the current credit card transaction sync flow to locate the insert and update points:

    rg -n "syncCreditCardTransactions" src/open-finance/sync-steps.ts
    sed -n '1030,1225p' src/open-finance/sync-steps.ts

   Expected: you see the `processTransactions` function that writes transactions and a `createMany` with `skipDuplicates: true` (or similar) used for bulk insert.

2) Implement the reconciliation step in `src/open-finance/sync-steps.ts`:

   - Add a function or inline block after the bulk insert that prepares a list of transaction IDs and bill IDs from API results.
   - Query existing rows for those transaction IDs where `billId` (and/or `billIdPlaceholder`) is null.
   - Update only the bill ID fields for rows where the API provides a valid bill ID and the bill exists for the card.

   Keep updates scoped to the current user/card.

3) Add the one-off backfill script in `scripts/`:

   - Mirror the reconciliation logic from the sync step.
   - Fetch historical transactions according to Open Finance limits.
   - Log updated counts and exit cleanly on no-op runs.

4) Update documentation:

   - `docs/backend/sync-open-finance-data.md`: describe the reconciliation step and the backfill script.
   - If needed, reference `docs/open-finance/open-finance-transactions.md` for the historical limits.

5) Run tests:

    npm run test

   Expected: all tests pass. The new reconciliation test fails before the change and passes after.

## Tests

- Add a unit test in `src/open-finance/sync-steps.test.ts` to cover:
  - initial insert with null bill ID
  - later sync with bill ID now present
  - only bill ID fields updated

## Validation and Acceptance

1) Manual: run a credit card sync on a user whose bill closed after initial transaction ingestion, and confirm the previously null bill ID now appears in API responses returned by `GET /api/credit-card/accounts/[accountId]/transactions-current` (or the relevant bills endpoint). Expect the transaction to move out of “current” once it has a bill ID.

2) Backfill: execute the one-off script for a known user and verify it logs a non-zero update count when bill IDs are now available. Re-running it should log zero updates.

3) Automated: run `npm run test` and confirm all tests pass.

## Idempotence and Recovery

- The reconciliation logic is idempotent; rerunning it should not change rows that already have a bill ID.
- The backfill script should be safe to run multiple times; it should only update rows where bill ID is null.
- If a backfill run needs to be halted, it can be re-run without data loss or duplication.

## Artifacts and Notes

Expected log snippets (example):

    [sync] Reconciled bill IDs for 12 credit card transactions on account XXXX
    [backfill] Updated 148 transactions for user YYYY (0 skipped, 2 failed)

## Interfaces and Dependencies

- Update `syncCreditCardTransactions` in `src/open-finance/sync-steps.ts` to include a reconciliation phase after the bulk insert.
- Use the existing Prisma client in `src/lib/prisma` and existing Open Finance API helpers in `src/open-finance/api.ts`.
- The backfill script should live in `scripts/` and follow the existing script patterns (input parsing, logging, and error handling).


Plan updated on 2026-01-20: initial plan created after confirming scope, backfill approach, and documentation updates.
