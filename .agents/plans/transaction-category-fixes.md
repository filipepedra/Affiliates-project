# Transaction Category Fixes — ExecPlan

## 1) Context & Goal

- Fix caching/uniqueness to consider `partieCnpjCpf` when válido (non-null, not "00000000000").
- Persist `partieCnpjCpf` in `TransactionCategory` records when inserting.
- Provide a rebuild script that repopulates `TransactionCategory` from `UnifiedTransactions`, processing newest to oldest, without overwriting existing entries.

## 2) Requirements & Decisions (from clarifications)

- `partieCnpjCpf` stored as raw string; no extra normalization/validation beyond non-null and != "00000000000".
- Cache/lookup key: fallback to current `transactionName|sourceType|creditDebitType`; when `partieCnpjCpf` is válido, extend key with `partieCnpjCpf` (4-part key) and use it for lookup/insertion.
- Data source for rebuild: `UnifiedTransactions` only.
- Ordering for rebuild: `transactionDateTime` DESC.
- On conflicts during rebuild: never overwrite existing `TransactionCategory` rows.
- Batch processing allowed; simple batching preferred over streaming.
- Logging: succinct (counts + timing), no verbose flag requirement.
- Environment: use existing Prisma setup and package script `npm run rebuild:transaction-category` calling a script under `scripts/`.

## 3) Work Plan (phased)

1. Schema & Prisma layer
   - Add `partieCnpjCpf` column to `TransactionCategory` model in `prisma/schema.prisma`.
   - Add/adjust Prisma migration to include the column; ensure existing unique index strategy accommodates 4-part logic (see step 2).
   - Regenerate Prisma client.

2. Caching logic updates
   - Update cache key builder in `transaction-categorization-with-cache.ts` to use 4-part key when `partieCnpjCpf` is válido; otherwise keep 3-part key.
   - Update `getCachedCategory` and batch `findMany` queries to include the conditional key logic.
   - Update `saveCategoryToCache` (upsert/createMany path) to write `partieCnpjCpf` when present and use appropriate unique selector.
   - Ensure skip rules (investment/sameHolder/isBillPayment) still apply before cache lookup.

3. Rebuild script
   - Create `scripts/rebuild-transaction-category.ts` (run via `npm run rebuild:transaction-category`).
   - Logic: query `UnifiedTransactions` ordered by `transactionDateTime` DESC in batches; for cada transação, derive key (4-part if válido), and insert into `TransactionCategory` only if no existing row matches that key. Do not update existing rows.
   - Populate columns: transactionName, sourceType, creditDebitType, category (from UnifiedTransactions.category if exists), partieCnpjCpf (when válido), timestamps via defaults.
   - Collect and print summary counts: processed, inserted, skipped-existing, duration.

4. Tests / validation
   - Add/extend unit test(s) around cache key selection and lookup to cover cases with and without `partieCnpjCpf` válido.
   - (Optional, if time) add an integration-ish test for the rebuild helper logic (mocked Prisma) to ensure no overwrite and correct key choice.

5. Docs & scripts
   - Add npm script entry in `package.json` (e.g., `"rebuild:transaction-category": "tsx scripts/rebuild-transaction-category.ts"`).
   - Brief note in `docs/` or existing categorization docs if required (light touch since change is scoped); mention new key rule.

## 4) Risk & Rollback

- Migration risk: schema change on production table; ensure migration is additive and backfillable; no data loss expected.
- Cache key change could miss existing rows lacking `partieCnpjCpf`; fallback 3-part key mitigates.
- Rebuild script must avoid overwrites; use find/unique guard before insert.
- Rollback: revert migration and code; drop column if needed; remove new script and package entry.

## 5) Deliverables

- Updated Prisma schema + migration including `partieCnpjCpf` column in `TransactionCategory`.
- Updated categorization cache logic (lookups + writes) using conditional 4-part key.
- New rebuild script under `scripts/` and npm script to run it; summary logging.
- Tests covering key selection/lookup behavior.
