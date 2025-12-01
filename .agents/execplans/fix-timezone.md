# Fix timezone formatting in finance transactions

This ExecPlan is a living document and follows `.agents/PLANS.md`. Keep `Progress`, `Surprises & Discoveries`, `Decision Log`, and `Outcomes & Retrospective` updated as the work advances.

## Purpose / Big Picture

Currently both the virtualized RecentTransactionsList (`src/components/recent-transactions-list.tsx`) and the tabular transactions view (`src/components/recent-transactions.tsx`) call `format`/`toLocaleDateString` with `timeZone: "UTC"`, so the `/financas` screens show UTC timestamps. After this change, every transaction list under `/financas` will consistently format dates and times in Brazil’s `America/Sao_Paulo` zone (UTC-3). Users will see transaction times that match the local business day without needing to mentally rebase from UTC. The plan explains how to remove the hard-coded UTC formatting, wire in the Brazil timezone, and validate the rendered strings via the UI and any automated checks.

## Progress

- [x] (2025-12-01 16:00Z) Confirmed that both `RecentTransactionsList` and the table view render `timeZone: "UTC"` and selected them as the focus for the fix.
- [x] (2025-12-01 16:25Z) Added `date-fns-tz`, created `src/lib/date-utils.ts`, and switched both components to use `formatBrazilDate` on every divider and transaction timestamp.
- [ ] (2025-12-01 16:45Z) Validate with `npm run lint` (blocked by existing ESLint errors in unrelated files; see Surprises & Discoveries).

## Surprises & Discoveries

- `npm run lint` currently fails before our change can be confirmed because many unrelated files already violate ESLint (`FinancesViewHooks` unused, missing `onRouterTransitionStart` export for Sentry instrumentation, and other lint errors in `src/app/...`, API routes, hooks, and libs). The failure output also quotes Sentry’s advisory about adding `onRouterTransitionStart` in `instrumentation-client.ts` before continuing.

## Decision Log

- Decision: target only the two components that explicitly format in UTC (`RecentTransactionsList` and `RecentTransactions`), leaving other pages untouched.
  Rationale: The user’s request references these components directly, and other areas already inherit locale defaults or were not noted.
  Date/Author: 2025-12-01 / Codex.
- Decision: use `date-fns-tz`’s `formatInTimeZone` to build a shared `formatBrazilDate` helper instead of trying to rely on `date-fns`’s optional `timeZone` argument or manual Intl code.
  Rationale: `format` from `date-fns` ignores `timeZone`, so we would either have to duplicate formatting logic or add a helper; `date-fns-tz` keeps the same tokens and Portuguese locale while respecting Brazil’s timezone.
  Date/Author: 2025-12-01 / Codex.

## Outcomes & Retrospective

- Implemented `formatBrazilDate` and re-rendered both transaction lists in `America/Sao_Paulo`; the code change now exists but has not yet cleared automated validation because `npm run lint` is blocked by pre-existing errors.

## Context and Orientation

`src/components/recent-transactions-list.tsx` renders the virtual list of transactions with sticky date dividers followed by `format(date, ... , { timeZone: "UTC" })` in two spots: time of each transaction and the divider label. `src/components/recent-transactions.tsx` creates a table using `react-table` where the date column currently does `new Date(...).toLocaleDateString("pt-BR", { timeZone: "UTC" })`. The data already comes from the backend in UTC, so we simply need to render it in `America/Sao_Paulo`. This repo uses Next.js with client components; both files are purely client-facing, so there are no server-time helpers involved. Any timezone helper introduced must run in the browser and work with the existing `pt-BR` locale.

## Plan of Work

1. Confirm all uses of `timeZone: "UTC"` within the `/financas` transaction views (done via `rg -n`), so we know the precise render paths that must change.
2. Choose `date-fns-tz` and build `formatBrazilDate` in `src/lib/date-utils.ts` to keep existing `date-fns` format tokens while respecting `America/Sao_Paulo` (this helper already exists now).
3. Update `TransactionItem`’s timestamp and its `DateDivider` label to call `formatBrazilDate(date, pattern)` so both the time and the sticky date header render consistently in GMT-3 (done).
4. Update the table’s date column to use the same helper, ensuring every listing under `/financas` now relies on `America/Sao_Paulo` formatting (done).
5. Keep documentation of the helper usage and dependency by noting the import path and the need to pass Date objects to `formatBrazilDate` (already recorded above).
6. Re-run `npm run lint`/`npm run test` to confirm the change; at the moment, lint is blocked by numerous unrelated ESLint violations elsewhere, so the command must be re-run once those pre-existing issues are resolved.
7. When lint/test pass, start `npm run dev`, navigate to `/financas`, and verify that a UTC timestamp such as `2025-12-01T03:00:00Z` shows `00:00` on the Brazil timezone list and that the divider still prints the Portuguese date string.

## Concrete Steps

1. Working directory: `/Users/thomasmachado/Github/worktrees/timezone-fix`.
2. Run `rg -n "timeZone: \"UTC\"" src/components/recent-transactions{,-list}.tsx` to pinpoint the `format`/`toLocaleDateString` calls that hardcode UTC (this confirmed the only occurrences were inside the virtualized list and the table date column).
3. Install the timezone helper dependency while avoiding the corrupted default cache: `npm install date-fns-tz --cache /tmp/npm-cache` (this succeeds even though the default `$HOME/.npm` cache is not writable).
4. Create `src/lib/date-utils.ts` with `formatBrazilDate` that wraps `formatInTimeZone` and enforces the `America/Sao_Paulo` zone with the `pt-BR` locale, then import it from both components.
5. Edit `src/components/recent-transactions-list.tsx` to convert each transaction’s `dateTime` into a `Date`, reuse `formatBrazilDate(date, "HH:mm")` for the time, and apply the same helper inside `DateDivider` for the Portuguese date string.
6. Edit `src/components/recent-transactions.tsx` so the date column calls `formatBrazilDate(new Date(row.getValue("dateTime")), "P")` instead of the native `toLocaleDateString` with UTC.
7. Run `npm run lint` to validate; the command currently fails because of existing lint errors (e.g., `FinancesViewHooks is defined but never used` and other ESLint violations across admin pages and API routes). The relevant snippet from the failure is:
   ```text
   next lint
   > next lint
   ./src/app/admin/financas/page.tsx
   7:8  Error: 'FinancesViewHooks' is defined but never used.
   ... (many other pre-existing errors and Sentry instrumentation message)
   ```

## Validation and Acceptance

1. Run `npm run lint`; currently this command fails before our change can be verified because of unrelated ESLint violations (unused imports, missing helper exports, and other admin/api rule violations). When those issues are resolved, the command should finish cleanly with output similar to `next lint
   > Completed without errors`.
2. Run `npm run test` if available; no new tests were added for this formatting change, but ensure the suite passes once the lint suite is clean.
3. Start `npm run dev`, navigate to `http://localhost:3000/financas`, and check that a transaction timestamp such as `2025-12-01T03:00:00Z` now renders as `00:00` (GMT-3) and that the surrounding date divider still prints the Portuguese-formatted date in the Brazil timezone.
4. Capture the observed string so another reviewer can replicate the scenario (e.g., seed a transaction with that UTC timestamp or inspect network data in the browser to confirm the rendered text matches the helper’s output).

## Idempotence and Recovery

- All edits are additive or replace formatting calls; rerunning the same steps rewrites the same files with the same helpers. If formatting changes break the UI, revert to the prior commit or restore the helper path since the operations do not modify data.
- Re-running `npm run lint`/`npm run test` after adjustments ensures you can revalidate without side effects.

## Artifacts and Notes

- Lint failure snippet from `npm run lint`; the output shows the command halting before our change is evaluated because of pre-existing errors (unused types, missing instrumentation exports, etc.). Keep this log if we need to re-run the command after those issues are fixed:
  ```text
  next lint
  > next lint
  ./src/app/admin/financas/page.tsx
  7:8  Error: 'FinancesViewHooks' is defined but never used.  @typescript-eslint/no-unused-vars
  ./src/app/admin/sync-all/page.tsx
  15:10  Error: 'Progress' is defined but never used.  @typescript-eslint/no-unused-vars
  ...
  ```
- Manual verification idea: seed or inspect a UTC timestamp such as `2025-12-01T03:00:00.000Z` and confirm the RecentTransactions list and table both display `00:00` plus the Brazilian date string provided by `formatBrazilDate`.

## Interfaces and Dependencies

- `src/lib/date-utils.ts` now exposes `formatBrazilDate(date: Date | number, pattern: string, options?: FormatOptions)` and the `BRAZIL_TIME_ZONE` constant so components can re-use the exact token set from `date-fns` while always formatting in `America/Sao_Paulo` with the `pt-BR` locale.
- `src/components/recent-transactions-list.tsx` and `src/components/recent-transactions.tsx` should import `formatBrazilDate` and pass actual `Date` objects before rendering each column/divider.
- `date-fns-tz` was added to `package.json`/`package-lock.json` to supply `formatInTimeZone`; keep the dependency to keep formatting stable in browsers.
- No backend changes are required because transaction timestamps already arrive in UTC; the change remains in React rendering logic.
## Revision Notes

- (2025-12-01) Added the `formatBrazilDate` helper, rewired both `/financas` lists to consume it, documented the `npm run lint` failure, and recorded why `date-fns-tz` was introduced so future agents know the rationale for the change.
