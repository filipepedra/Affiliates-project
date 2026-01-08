# Align CLI cursor update with cron behavior

This ExecPlan is a living document. Sections `Progress`, `Surprises & Discoveries`, `Decision Log`, and `Outcomes & Retrospective` will evolve as work proceeds. Follow `.agents/PLANS.md` for formatting expectations and continuously update this plan, because it must remain self-contained for any novice implementer.

## Purpose / Big Picture

After this change, the `scripts/sync-user-data.ts` CLI will update `lastTransactionUpdate` using the same logic the cron job already follows: it will advance the cursor only when the newest transaction timestamp seen during the run is strictly newer than the stored cursor. This prevents a manual run that processes only historic transactions from blocking future cron syncs. The behavior can be observed by running the CLI against an account with no recent activity and verifying that `lastTransactionUpdate` stays at the latest transaction date rather than the current timestamp.

## Progress

- [x] (2025-11-26 13:15Z) Understand how `cron` sync calculates and updates `lastTransactionUpdate`.
- [x] (2025-11-26 13:25Z) Update CLI account sync section to compute the cursor from fetched transactions and only save it when new.
- [x] (2025-11-26 13:30Z) Apply the same cursor fix to the credit card sync section.
- [x] (2025-11-26 13:45Z) Attempt `npm run lint` to validate; job fails because of existing unrelated ESLint/prettier issues across the repo.

## Surprises & Discoveries

- Observation: `npm run lint` currently fails before and after these edits because of many unrelated lint/prettier/TypeScript warnings and errors (unused vars, unexpected `any`, Next.js recommendations, etc.).
  Evidence: the lint log begins with `Error: 'Progress' is defined but never used.` in `src/app/admin/sync-all/page.ts` and the `@sentry/nextjs ACTION REQUIRED` message about `instrumentation-client`, and continues with hundreds of existing warnings/emitted TypeScript errors.

## Decision Log

- Decision: Mirror cron cursor logic instead of using `new Date()` in the CLI updates. Rationale: Otherwise the CLI can leave the cursor at “now” even when only older transactions are synced, which freezes next cron run. Date/Author: 2025-11-26 / Codex assistant.
- Decision: Keep the CLI cursor advance gated by both `newTransactionsCount > 0` and `shouldAdvanceCursor(...)`. Rationale: The script already counted newly inserted transactions, so combining that with the cron-style cursor guard prevents our fix from moving the cursor when nothing new was written while still solving the regression. Date/Author: 2025-11-26 / Codex assistant.

## Outcomes & Retrospective

- Completed: CLI now mirrors cron cursor behavior for accounts and credit cards, preventing manual syncs from freezing future cron runs. Remaining open work is the wider lint/format/TS cleanup that already blocks `npm run lint`.

## Context and Orientation

`cron` sync reads `lastTransactionUpdate` from `prisma.account` and `prisma.creditCard`, filters fetched Open Finance transactions using `date-fns` `isAfter`, and advances the cursor only if `getLatestTransactionTimestampMs` returns a timestamp newer than the stored cursor. `scripts/sync-user-data.ts` shares the same models but currently writes `new Date()` to `lastTransactionUpdate` whenever new transactions are inserted. The relevant files are `scripts/sync-user-data.ts` (account sync around lines 410-515 and credit card sync around lines 662-890) and `src/lib/cron-sync.ts` (cursor helpers around the top of the file). Any plan must update the CLI script to mirror `shouldAdvanceCursor` semantics defined in `src/lib/sync-cursor.ts`.

## Plan of Work

First, read the helper utilities `src/lib/sync-cursor.ts` to understand `getLatestTransactionTimestampMs` and `shouldAdvanceCursor`. Then inspect the CLI account sync block to see where `lastTransactionUpdate` is currently set. Replace the `new Date()` assignment with logic that captures the newest `transactionDateTime` from the fetched batch and only writes it if it advances the cursor, using the same helper as the cron job. Repeat this for the credit card sync portion. Keep the rest of `lastTransactionSync` behavior unchanged.

## Concrete Steps

1. From the repository root `/Users/thomasmachado/Github/worktrees/matiola`, open `src/lib/sync-cursor.ts` and understand the helper functions; note their signature and usage.
2. Edit `scripts/sync-user-data.ts` to capture `latestTransactionDateTimeMs` right after processing API transactions and before the `prisma.account.update` call.
3. Use the helper `shouldAdvanceCursor(latestTransactionDateTimeMs, account.lastTransactionUpdate)` to decide whether to include `lastTransactionUpdate` in the `prisma.account.update` payload.
4. Mirror the same approach in the credit card sync block just before updating `prisma.creditCard`.
5. Confirm no other parts of the script rely on `lastTransactionUpdate` being set to `new Date()`.
6. Run any available quick checks (`npm run lint`/`npm run test` if practical) and document outputs.

## Validation and Acceptance

After editing, run `npm run lint` from the repository root and expect success or note lint warnings. Then mimic the cron behavior by running the CLI (`node scripts/sync-user-data.ts <userId> --skip-unified --skip-categorize` if needed) against test data where only old transactions exist and verify via `prisma` query or log output that `lastTransactionUpdate` in the affected account/credit card equals the newest transaction timestamp, not the current time. The change is accepted once `lastTransactionUpdate` only moves forward when at least one transaction in the batch has a timestamp greater than the previous cursor.

## Idempotence and Recovery

These edits are additive and rerunnable: updating the cursor logic can be repeated safely because each run recomputes the max timestamp before writing. If a mistake occurs, revert the script to the previously checked-in version before rerunning; the change only affects metadata updates, so running the CLI multiple times has no side effects beyond overwriting the cursor when permitted.

## Artifacts and Notes

- Example expected diff snippet (to be produced during implementation):
  - `lastTransactionUpdate: new Date()`
  * `const latestTransactionDateTimeMs = getLatestTransactionTimestampMs(transactionsData.data);`
  * `const shouldAdvanceLastTransactionUpdate = shouldAdvanceCursor(latestTransactionDateTimeMs, account.lastTransactionUpdate);`
  * `...(shouldAdvanceLastTransactionUpdate ? { lastTransactionUpdate: new Date(latestTransactionDateTimeMs) } : {})`

## Interfaces and Dependencies

`shouldAdvanceCursor(latestTimestampMs: number | null, currentCursor?: Date | null): boolean` is defined in `src/lib/sync-cursor.ts`. Use it directly within `scripts/sync-user-data.ts`. Ensure `getLatestTransactionTimestampMs` is imported from the same module if not already. The functionality depends on `prisma.account.update` and `prisma.creditCard.update` to accept partial payloads.

## Plan Update Note

Noted plan progress, captured the lint failure as a surprise, and recorded the rationale for retaining the `newTransactionsCount` guard while still updating `lastTransactionUpdate` from the latest transaction timestamp.
