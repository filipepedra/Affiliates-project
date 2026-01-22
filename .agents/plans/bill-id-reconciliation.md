# Reconcile credit card bill IDs for existing transactions

This plan is a living document. The sections `Progress`, `Surprises & Discoveries`, `Decision Log`, and `Outcomes & Retrospective` must be kept up to date as work proceeds.

This plan must be maintained according to `./.agents/PLANS.md`.

## Purpose / Big Picture

Users will no longer see credit card transactions stuck without a bill ID even when `transactions-current` omits `billId`. The sync pipeline will reconcile bill IDs in two ways: it will use the `billId` that arrives with transactions whenever available, and it will explicitly fetch bill transactions for newly synced bills to fill missing `billId`s by matching on `transactionId`. A one-off backfill script will repair historical data so past transactions are updated too. Success is observable by running a sync for a card that has an invoice close after initial ingestion (where current transactions lack `billId`) and seeing the previously null bill ID populate after the bills step, and by running the backfill script and seeing it update existing rows.

## Progress

- [x] (2026-01-20 00:00Z) Review current credit card sync transaction flow in `src/open-finance/sync-steps.ts` and identify insertion/update points for bill ID reconciliation.
- [x] (2026-01-20 00:00Z) Implement post-insert reconciliation in `syncCreditCardTransactions` to update bill ID fields only when previously null and now provided.
- [x] (2026-01-20 00:00Z) Add one-off backfill script under `scripts/` to reconcile historical bill IDs within Open Finance limits.
- [x] (2026-01-20 00:00Z) Add/adjust tests covering the reconciliation behavior.
- [x] (2026-01-20 00:00Z) Update documentation to describe the reconciliation step and backfill.
- [x] (2026-01-20 00:00Z) Run tests and validate behavior manually where feasible (initial `npm run test` failed on new sync-steps test; reran `npm run test -- sync-steps.test.ts` after fix).
- [x] (2026-01-21 00:00Z) Update `syncCreditCardBills`/pipeline to capture newly synced bill IDs and trigger bill-transactions reconciliation when `billId` is missing.
- [x] (2026-01-21 00:00Z) Adjust reconciliation helper(s) to support reconciliation from bill-transactions results even when `billIdPlaceholder` is null.
- [x] (2026-01-21 00:00Z) Expand tests to cover reconciliation via bill-transactions when `transactions-current` omits `billId`.
- [x] (2026-01-21 00:00Z) Update documentation to describe the explicit bill-transactions reconciliation step and its quota impact.
- [x] (2026-01-21 00:00Z) Re-run full test suite and validate behavior manually where feasible.

## Surprises & Discoveries

- Observation: `syncCreditCardTransactions` already uses per-transaction upserts rather than a bulk insert with `skipDuplicates`.
  Evidence: `src/open-finance/sync-steps.ts` uses `prisma.creditCardTransaction.upsert` inside `processTransactions`.
- Observation: `jest.clearAllMocks()` does not reset mock implementations, which affected the new sync-steps test.
  Evidence: `sync-steps.test.ts` reused a prior `getAllTransactions` mock until explicitly overridden.
- Observation: Open Finance does not guarantee `billId` for `transactions-current`, so relying on current transactions alone leaves gaps.
  Evidence: Open Finance spec indicates `billId` is not required and can be absent until the bill closes.

## Decision Log

- Decision: Keep per-transaction upserts and add a targeted reconciliation step for bill IDs only.
  Rationale: The current implementation already uses upserts; reconciliation should align with that flow and avoid a larger refactor.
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

- Decision: Add reconciliation that leverages stored `billIdPlaceholder` values (plus bill-transaction responses) because the existing sync path is upsert-based, not bulk insert-based.
  Rationale: Uses the data we already store for reconciliation and keeps the change scoped to bill ID fields.
  Date/Author: 2026-01-20 / Codex

- Decision: Add an explicit bill-transactions reconciliation step for newly synced bills to cover cases where `transactions-current` omits `billId`.
  Rationale: Guarantees eventual bill ID linkage without requiring manual backfills, while keeping API usage scoped to newly available bills.
  Date/Author: 2026-01-21 / Codex

- Decision: Avoid overwriting existing `billId`/`billIdPlaceholder` values when API responses omit `billId`.
  Rationale: Prevents a later `transactions-current` sync from nulling out previously reconciled bill IDs.
  Date/Author: 2026-01-21 / Codex

## Outcomes & Retrospective

- Outcome: Added bill-transactions reconciliation for newly synced bills, updated sync to avoid clearing bill IDs, expanded tests, and refreshed documentation.
- Remaining: Manual validation on a real user/card where `transactions-current` omits `billId`.
- Lesson: For Jest tests, reset or override mock implementations when prior tests set persistent mockResolvedValue behavior.

## Context and Orientation

The Open Finance sync pipeline lives in `src/open-finance/sync-steps.ts`, with `syncCreditCardTransactions` handling the ingestion of credit card transactions. Each transaction can reference a bill ID; if the bill does not yet exist when the transaction is first ingested, the code stores a `billIdPlaceholder` for later reconciliation. Today, the pipeline uses per-transaction upserts and reconciles using placeholders, but it does not explicitly fetch bill transactions for newly synced bills, which is required because `transactions-current` can omit `billId`. The sync pipeline is invoked from `src/open-finance/syncUserPipeline.ts` and feeds downstream unified transaction processing.

Credit card bill limits and date windows are documented in `docs/open-finance/open-finance-transactions.md`. General Open Finance sync documentation is in `docs/backend/sync-open-finance-data.md`. Scripts live under `scripts/` and are executed via `npm run <script>` or `tsx` as configured in the repository.

A “reconciliation step” in this plan means a targeted database update that only fills missing bill ID fields on existing rows. A “backfill script” means a one-off, operator-invoked script that iterates through historical data sources permitted by Open Finance quotas and updates missing bill IDs.

## Plan of Work

### Code

First, extend `syncCreditCardBills` and the pipeline to expose which bill IDs are newly synced for each card. That requires comparing the API bill list with existing bills in the database (per card) and returning a list of new bill IDs (or a structured map). Use this data to decide which bills to reconcile in the next stage without calling the bill-transactions endpoint for every bill on every run.

Second, update `syncCreditCardTransactions` (or a new helper called from `syncUserPipeline` after bills sync) to fetch `/bills/{billId}/transactions` for the newly synced bills and reconcile missing `billId` values by matching on `transactionId`. This must work even when `billIdPlaceholder` is null. The update must be narrow: only bill ID fields, no other transaction fields. It must be scoped to the current card/user and idempotent if re-run.

Third, keep the one-off script under `scripts/` but align it with the new reconciliation logic (bill-transactions reconciliation by `transactionId`, not only placeholders). It should respect the existing Open Finance date windows and limits described in `docs/open-finance/open-finance-transactions.md`, and reuse existing API helpers to fetch bill transactions. The script should accept a user identifier or consent/card scope (matching existing script conventions) and log how many rows were updated. The script should be safe to run multiple times.

Fourth, update tests in `src/open-finance/sync-steps.test.ts` (or a new focused test file if needed) to cover the scenario where `transactions-current` omits `billId`, a new bill is synced, and reconciliation via bill-transactions fills the missing `billId`. The test should verify that only bill ID fields change on existing rows and that the reconciliation does not overwrite other fields.

Fifth, update documentation: add a note to `docs/backend/sync-open-finance-data.md` describing the explicit bill-transactions reconciliation step, when it runs (new bills), and the backfill script. Reference `docs/open-finance/open-finance-transactions.md` for the allowable historical windows and quota impact.

### Product Analytics (optional)

No new analytics events are required for this change.

### Logs

- Sentry: capture unexpected errors during reconciliation or backfill execution with context of the card/account and bill ID counts, excluding PII.
- Logs: write informational logs for reconciliation counts and backfill progress, in English, matching existing logging style.

## Diagram

The implementation follows this flow:

    flowchart TD
      A[Sync starts] --> B[Fetch transactions from Open Finance]
      B --> C[Upsert transactions]
      C --> D[Collect existing tx where billId was null and now provided]
      D --> E[Update only billId/billIdPlaceholder on existing rows]
      E --> F[Fetch bills and detect new bill IDs]
      F --> G[Fetch bill transactions for new bills]
      G --> H[Update billId for matching transactions by transactionId]
      H --> I[Sync completes]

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

   Expected: you see the `processTransactions` function that writes transactions using per-transaction `upsert` calls.

2) Implement the reconciliation step in `src/open-finance/sync-steps.ts`:

   - After per-transaction upsert, keep the placeholder reconciliation as-is.
   - Add a new reconciliation stage (after bills sync) that:
     - identifies newly synced bill IDs per card,
     - calls `/bills/{billId}/transactions`,
     - updates rows with matching `transactionId` where `billId` is null (even if `billIdPlaceholder` is null).

   Keep updates scoped to the current user/card.

3) Align the one-off backfill script in `scripts/`:

   - Mirror the bill-transactions reconciliation logic from the sync step.
   - Fetch historical transactions according to Open Finance limits.
   - Log updated counts and exit cleanly on no-op runs.

4) Update documentation:

   - `docs/backend/sync-open-finance-data.md`: describe the placeholder reconciliation, the new bill-transactions reconciliation step, and the backfill script.
   - If needed, reference `docs/open-finance/open-finance-transactions.md` for the historical limits.

5) Run tests:

    npm run test

   Expected: all tests pass. The new reconciliation test fails before the change and passes after.

## Tests

- Add tests in `src/open-finance/sync-steps.test.ts` to cover:
  - initial insert with null bill ID
  - later bill sync triggers bill-transactions reconciliation even when placeholder is null
  - only bill ID fields updated

## Validation and Acceptance

1) Manual: run a credit card sync on a user whose bill closed after initial transaction ingestion (and whose `transactions-current` lacks `billId`). Confirm the bill sync triggers a bill-transactions reconciliation and the previously null bill ID appears in the database and API responses.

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

- Update `syncCreditCardBills` to return a list of newly synced bill IDs (per card), and update `syncUserPipeline` to pass that into the reconciliation step.
- Add a new reconciliation helper that consumes bill-transactions results and fills missing `billId` by `transactionId`, even when `billIdPlaceholder` is null.
- Use the existing Prisma client in `src/lib/prisma` and existing Open Finance API helpers in `src/open-finance/api.ts`.
- The backfill script should live in `scripts/` and follow the existing script patterns (input parsing, logging, and error handling).


Plan updated on 2026-01-20: initial plan created after confirming scope, backfill approach, and documentation updates.
Plan updated on 2026-01-20: noted upsert-based sync behavior and added reconciliation via `billIdPlaceholder` to match current implementation.
Plan updated on 2026-01-20: recorded test runs and the mock reset discovery for future reruns.
Plan updated on 2026-01-20: filled Outcomes & Retrospective after completing implementation.
Plan updated on 2026-01-21: expanded plan to include bill-transactions reconciliation for newly synced bills because `transactions-current` can omit `billId`.
Plan updated on 2026-01-21: completed bill-transactions reconciliation changes, tests, and documentation updates.
