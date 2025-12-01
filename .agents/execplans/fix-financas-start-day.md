# Fix finances chart end-month logic with Brazil TZ and startDay rule

This ExecPlan must be maintained per .agents/PLANS.md. It is self-contained for a novice to implement and validate the change end-to-end.

## Purpose / Big Picture

Users need the /financas charts (expenses/income) to show the correct last bar and totals based on their custom month start day. If today’s day is >= startDay, the last bar should represent the next calendar month; otherwise it represents the current month. All calculations must respect the Brazil timezone (America/Sao_Paulo) so late-night server time does not misplace transactions. After implementation, a user with startDay=21 visiting on 28 Nov 2025 should see the last bar labeled “dez” and totals covering 21 Nov–20 Dec.

## Progress

- [x] (2025-12-01 15:00Z) Drafted compliant ExecPlan (this document).
- [x] (2025-12-01 18:41Z) Audited `getCustomMonthPeriods` and related helpers plus their UI/backend call sites to confirm the current anchor logic and shared usage.
- [x] (2025-12-01 19:04Z) Redesigned `getCustomMonthPeriods` to anchor in America/Sao_Paulo, compute Brazil-local instants, and apply the `today.day >= startDay` rule for the end month.
- [x] (2025-12-01 19:22Z) Added dedicated unit tests covering startDay=21 and startDay=5 on 2025-11-28 and confirmed them with `npm run test -- src/lib/transactions/__tests__/date-utils.test.ts`.
- [x] (2025-12-01 19:35Z) Backend aggregation (`src/lib/unified-transactions.ts`) already reuses `getCustomMonthPeriods`, so the API inherited the Brazil-time periods automatically.
- [x] (2025-12-02 00:48Z) Introduced `getFakeFinancialToday()` plus optional `referenceDate` plumbing so developers can override the reference day via `NEXT_PUBLIC_FAKE_FINANCIAL_TODAY` / `FAKE_FINANCIAL_TODAY` during tests.
- [x] (2025-12-02 00:58Z) Extended the unit tests to assert that providing an explicit reference date still produces the expected “dezembro” last bar.
- [ ] Manual sanity check in UI for startDay 21 and 5; run lint/tests (eslint still fails globally; see log).
- [ ] Write Outcomes & Retrospective entry after validation.

## Surprises & Discoveries

- Observation: `getCustomMonthPeriods` is reused by the client chart (`src/components/finances/FinancesView.tsx`), the category hook in `src/hooks/unified-transactions-shared.ts`, and the backend aggregator in `src/lib/unified-transactions.ts`, so a single helper change will simultaneously affect labels, totals, and the data returned by the API. Evidence: `rg getCustomMonthPeriods` listed these files.
- Observation: the helper currently locks “today” to `startOfDay(new Date())`, which uses the server timezone. Because users expect Brazil (GMT-3) boundaries, the day comparison is already misaligned and must switch to America/Sao_Paulo to obey the startDay rule. Evidence: inspect `getCustomMonthPeriods` definition above.
- Observation: `date-fns-tz@3.2.0` exports `toZonedTime`/`fromZonedTime` instead of the older `utcToZonedTime`/`zonedTimeToUtc`. The first test run failed with `TypeError: utcToZonedTime is not a function`, so the helper had to be reworked to use the new APIs. Evidence: Jest failure logged at 2025-12-01 19:20Z for `src/lib/transactions/__tests__/date-utils.test.ts`.

## Decision Log

- Decision: Use `date-fns-tz@3.2.0` and its `toZonedTime`/`fromZonedTime` helpers when computing Brazil-local dates and period boundaries, rather than the removed `utcToZonedTime`/`zonedTimeToUtc`. Rationale: the new API directly converts between UTC instants and specific IANA timezones and it’s the only export available in the library version we added as a dependency. Date/Author: 2025-12-01 (Codex).

## Outcomes & Retrospective

To be filled after validation.

## Context and Orientation

- Custom month helpers live in `src/lib/transactions/date-utils.ts`, notably `getCustomMonthPeriods`, `getCustomMonthStart/End/Key` and `getPeriodStartForMonth`. They now anchor on `America/Sao_Paulo`, expose `getFakeFinancialToday()` to centralize `NEXT_PUBLIC_FAKE_FINANCIAL_TODAY` / `FAKE_FINANCIAL_TODAY` parsing, and accept an optional `referenceDate` for dev overrides.
- `/financas` uses `src/components/finances/FinancesView.tsx`, which calls `getCustomMonthPeriods(6, monthStartDay)` (with `monthStartDay` from `useCurrentUser`) to build monthly chart data and pass the periods to `allTransactions` aggregation logic inside the component.
- The category hook (`src/hooks/unified-transactions-shared.ts` → `useCategoryTransactions`) also calls `getCustomMonthPeriods(6, monthStartDay)` after invoking its optional `getMonthStartDay` helper, so both chart selection and detail panels rely on that same helper.
- Backend aggregation in `src/lib/unified-transactions.ts` similarly calls `getCustomMonthPeriods(6, monthStartDay)` (with `monthStartDay` fetched from Prisma) before bucketing transactions for `monthlyTotals` and `categoriesByMonth`. It uses the first period to compute `sixMonthsAgo` and only streams transactions that land in those windows.
- Timezone is currently implicit (via `new Date()`/`startOfDay`), so comparisons happen in the server TZ. We must switch every helper to America/Sao_Paulo so the `today.day >= startDay` logic matches the user-facing locale.
- Number of bars is fixed at 6. User startDay examples: 21 (current bug context) and 5 (should keep last bar as current month when today is 28 Nov 2025).

## Plan of Work

1) Audit
   Describe current logic for anchor month and label derivation in date-utils.ts; list every call site using getCustomMonthPeriods (UI and API). Confirm whether any other helpers compute months independently.

2) Redesign helper
   Define a single TZ-aware function (America/Sao_Paulo) that:
   - Computes today in Brazil TZ (or an injected reference date for dev overrides).
   - Sets anchorMonth = current month if today.day < startDay; else anchor = current month + 1.
   - Generates 6 periods counting backwards from anchor, each period spanning startDay of month M to startDay-1 of month M+1, inclusive.
   - Produces stable keys/labels (label should be the month name of the anchor month for that period) and returns start/end Date objects suitable for comparisons.
   Use date-fns-tz (`toZonedTime`/`fromZonedTime`) to avoid DST pitfalls, and expose `getFakeFinancialToday` so dev tooling can feed `NEXT_PUBLIC_FAKE_FINANCIAL_TODAY` or `FAKE_FINANCIAL_TODAY` into the helper when needed.

3) Update helper implementation
   Modify getCustomMonthPeriods (and related helpers if needed) in src/lib/transactions/date-utils.ts to use the new anchor logic and TZ handling. Keep API shape the same for callers. Ensure boundaries include the last second of the period end.

4) Propagate to backend aggregation
   Update src/lib/unified-transactions.ts to rely on the revised helper and to convert transaction datetimes to Brazil TZ before period comparisons. Ensure the same period list is used for monthlyTotals and categoriesByMonth so API and UI stay in sync.

5) Tests
   Add/adjust unit tests (likely colocated near date-utils or a new test file) to cover:
   - today=2025-11-28 BR, startDay=21 → periods end with label “dez”, last period covers 2025-11-21..2025-12-20.
   - today=2025-11-28 BR, startDay=5 → last label “nov”, last period covers 2025-11-05..2025-12-04.
   - Edge inclusivity: transaction exactly at period end/start falls into the correct bucket.

6) Validation
   - Run unit tests and lint.
   - Manual check: start dev server, mock user with monthStartDay=21 and inspect /financas shows last bar “dez”; change to 5 and last bar “nov”. Totals should reflect the correct window (spot-check by adding a transaction on boundary dates).

- After edits, run `npm run lint` (note: still fails globally because of existing issues unrelated to this change).
- Run relevant tests: `npm run test -- src/lib/transactions/__tests__/date-utils.test.ts`.
- For manual check: set `NEXT_PUBLIC_FAKE_FINANCIAL_TODAY=2025-11-28` before `npm run dev`, then visit http://localhost:3000/financas to see the overridden last bar.
- `npm run lint` was attempted but still fails globally because numerous unrelated ESLint issues already exist; collect the output in the final report.
- `npm run test -- src/lib/transactions/__tests__/date-utils.test.ts` now passes after the helper and tests were updated.

## Validation and Acceptance

Feature is acceptable when:
- Unit tests described above pass and demonstrate correct period generation for startDay 21 and 5.
- /financas shows six bars; with startDay=21 and date 2025-11-28 (BR TZ), the last bar label is “dez” and its totals include transactions dated 2025-11-21..2025-12-20; with startDay=5, last bar label is “nov” and covers 2025-11-05..2025-12-04.
- Aggregated monthly totals from the API align with the same boundaries (no drift between backend and UI).
- When running locally with `NEXT_PUBLIC_FAKE_FINANCIAL_TODAY=2025-11-28`, `/financas` should continue to show the correct December/November final bars and the API response should include transactions from the matching custom period.

## Idempotence and Recovery

Edits are confined to helper and aggregation code; rerunning steps is safe. If tests fail due to TZ issues, re-run after confirming system timezone assumptions are not relied on; only the explicit Brazil TZ should matter. No data migrations are involved.

## Artifacts and Notes

Capture short snippets of test output and any boundary-case logs here as work progresses. Empty for now.

## Interfaces and Dependencies

- date-fns and date-fns-tz for timezone-safe date calculations. If date-fns-tz is not already imported in date-utils.ts, add it locally (no global changes needed elsewhere).
- getCustomMonthPeriods(months: number, monthStartDay: number) must keep its signature but return TZ-correct periods using the new anchor rule.
- Backend aggregator fetchUnifiedTransactions in src/lib/unified-transactions.ts must consume the same helper and perform comparisons with TZ-normalized datetimes.

---
Revision note (2025-12-02 01:15Z): Added optional reference-date plumbing plus `NEXT_PUBLIC_FAKE_FINANCIAL_TODAY`/`FAKE_FINANCIAL_TODAY` overrides and documented the new tests/manual steps in the plan.
