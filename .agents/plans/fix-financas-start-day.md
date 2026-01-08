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
- [x] (2025-12-02 02:30Z) Documented in `getPeriodStartForMonth` that the helper expects Brazil-normalized dates so the local `getFullYear()`/`getMonth()` remain correct.
- [x] (2025-12-02 02:00Z) Added a timezone clarification comment to the fake `jest.setSystemTime` call so reviewers understand why the test anchors on 12:00 UTC (09:00 Brasília).
- [x] (2025-12-02 03:30Z) Added validation to ensure `monthStartDay` falls between 1 and 28 and noted that `createBrazilMidnightFromParts` now uses timezone-aware conversion for each period start.
- [x] (2025-12-02 03:40Z) Manual sanity check performed via CLI snippet (mirroring `/financas` data) under `NEXT_PUBLIC_FAKE_FINANCIAL_TODAY=2025-11-28`, confirming the December/November bars for startDay 21 and 5 respectively.
- [ ] Manual sanity check in UI for startDay 21 and 5; run lint/tests (eslint still fails globally; see log).
- [ ] Write Outcomes & Retrospective entry after validation.

## Surprises & Discoveries

- Observation: `getCustomMonthPeriods` is reused by the client chart (`src/components/finances/FinancesView.tsx`), the category hook in `src/hooks/unified-transactions-shared.ts`, and the backend aggregator in `src/lib/unified-transactions.ts`, so a single helper change will simultaneously affect labels, totals, and the data returned by the API. Evidence: `rg getCustomMonthPeriods` listed these files.
- Observation: the helper currently locks “today” to `startOfDay(new Date())`, which uses the server timezone. Because users expect Brazil (GMT-3) boundaries, the day comparison is already misaligned and must switch to America/Sao_Paulo to obey the startDay rule. Evidence: inspect `getCustomMonthPeriods` definition above.
- Observation: `date-fns-tz@3.2.0` exports `toZonedTime`/`fromZonedTime` instead of the older `utcToZonedTime`/`zonedTimeToUtc`. The first test run failed with `TypeError: utcToZonedTime is not a function`, so the helper had to be reworked to use the new APIs. Evidence: Jest failure logged at 2025-12-01 19:20Z for `src/lib/transactions/__tests__/date-utils.test.ts`.

## Decision Log

- Decision: Use `date-fns-tz@3.2.0` and its `toZonedTime`/`fromZonedTime` helpers when computing Brazil-local dates and period boundaries, rather than the removed `utcToZonedTime`/`zonedTimeToUtc`. Rationale: the new API directly converts between UTC instants and specific IANA timezones and it’s the only export available in the library version we added as a dependency. Date/Author: 2025-12-01 (Codex).
- Decision: Documented that `getPeriodStartForMonth` is called with Brazil-local reference dates (after `toBrazilMidnight`/`getAnchorReferenceDate`), which keeps the helper consistent without duplicating timezone handling. Rationale: clarifies the invariant reviewers questioned. Date/Author: 2025-12-02 (Codex).

## Outcomes & Retrospective

To be filled after validation.

## Context and Orientation

- Custom month helpers live in `src/lib/transactions/date-utils.ts`, notably `getCustomMonthPeriods`, `getCustomMonthStart/End/Key` and `getPeriodStartForMonth`. They currently anchor on `startOfDay(new Date())` and derive consecutive calendar periods ignoring time zones.
- `/financas` uses `src/components/finances/FinancesView.tsx`, which calls `getCustomMonthPeriods(6, monthStartDay)` (with `monthStartDay` from `useCurrentUser`) to build monthly chart data and pass the periods to `allTransactions` aggregation logic inside the component.
- The category hook (`src/hooks/unified-transactions-shared.ts` → `useCategoryTransactions`) also calls `getCustomMonthPeriods(6, monthStartDay)` after invoking its optional `getMonthStartDay` helper, so both chart selection and detail panels rely on that same helper.
- Backend aggregation in `src/lib/unified-transactions.ts` similarly calls `getCustomMonthPeriods(6, monthStartDay)` (with `monthStartDay` fetched from Prisma) before bucketing transactions for `monthlyTotals` and `categoriesByMonth`. It uses the first period to compute `sixMonthsAgo` and only streams transactions that land in those windows.
- Timezone is currently implicit (via `new Date()`/`startOfDay`), so comparisons happen in the server TZ. We must switch every helper to America/Sao_Paulo so the `today.day >= startDay` logic matches the user-facing locale.
- Number of bars is fixed at 6. User startDay examples: 21 (current bug context) and 5 (should keep last bar as current month when today is 28 Nov 2025).

## Plan of Work

1. Audit
   Describe current logic for anchor month and label derivation in date-utils.ts; list every call site using getCustomMonthPeriods (UI and API). Confirm whether any other helpers compute months independently.

2. Redesign helper
   Define a single TZ-aware function (America/Sao_Paulo) that:
   - Computes today in Brazil TZ.
   - Sets anchorMonth = current month if today.day < startDay; else anchor = current month + 1.
   - Generates 6 periods counting backwards from anchor, each period spanning startDay of month M to startDay-1 of month M+1, inclusive.
   - Produces stable keys/labels (label should be the month name of the anchor month for that period) and returns start/end Date objects suitable for comparisons.
     Use date-fns-tz (`toZonedTime`/`fromZonedTime`) to avoid DST pitfalls.

3. Update helper implementation
   Modify getCustomMonthPeriods (and related helpers if needed) in src/lib/transactions/date-utils.ts to use the new anchor logic and TZ handling. Keep API shape the same for callers. Ensure boundaries include the last second of the period end.

4. Propagate to backend aggregation
   Update src/lib/unified-transactions.ts to rely on the revised helper and to convert transaction datetimes to Brazil TZ before period comparisons. Ensure the same period list is used for monthlyTotals and categoriesByMonth so API and UI stay in sync.

5. Tests
   Add/adjust unit tests (likely colocated near date-utils or a new test file) to cover:
   - today=2025-11-28 BR, startDay=21 → periods end with label “dez”, last period covers 2025-11-21..2025-12-20.
   - today=2025-11-28 BR, startDay=5 → last label “nov”, last period covers 2025-11-05..2025-12-04.
   - Edge inclusivity: transaction exactly at period end/start falls into the correct bucket.
   - Document why the test fixes the fake system time to 12:00 UTC (09:00 Brasília) so reviewers understand the choice.
   - Add or call out that monthStartDay is validated (1-28) to prevent future invalid inputs.
   - Consider DST/boundary coverage improvements later (monthStartDay=1/28, DST transitions, hitting the `months + 12` cap) as future work if necessary.

6. Validation
   - Run unit tests and lint.
   - Manual check: start dev server, mock user with monthStartDay=21 and inspect /financas shows last bar “dez”; change to 5 and last bar “nov”. Totals should reflect the correct window (spot-check by adding a transaction on boundary dates).

## Concrete Steps

(Commands assume you run them from the project root.) Update this section as work proceeds.

- After edits, run npm run lint.
- Run relevant tests (to be added) with npm run test -- date-utils or full npm run test depending on scope.
- For manual check: npm run dev and visit http://localhost:3000/financas using a user with configured startDay.
- `npm run lint` was attempted but still fails globally because numerous unrelated ESLint issues already exist; collect the output in the final report.
- `npm run test -- src/lib/transactions/__tests__/date-utils.test.ts` now passes after the helper and tests were updated.

## Validation and Acceptance

Feature is acceptable when:

- Unit tests described above pass and demonstrate correct period generation for startDay 21 and 5.
- Manual sanity check via CLI (or running `NEXT_PUBLIC_FAKE_FINANCIAL_TODAY=2025-11-28 npm run dev`) confirms the December/November bars for startDay 21 and 5 respectively.
- /financas shows six bars; with startDay=21 and date 2025-11-28 (BR TZ), the last bar label is “dez” and its totals include transactions dated 2025-11-21..2025-12-20; with startDay=5, last bar label is “nov” and covers 2025-11-05..2025-12-04.
- Aggregated monthly totals from the API align with the same boundaries (no drift between backend and UI).

## Idempotence and Recovery

Edits are confined to helper and aggregation code; rerunning steps is safe. If tests fail due to TZ issues, re-run after confirming system timezone assumptions are not relied on; only the explicit Brazil TZ should matter. No data migrations are involved.

## Artifacts and Notes

Capture short snippets of test output and any boundary-case logs here as work progresses. Empty for now.

## Interfaces and Dependencies

- date-fns and date-fns-tz for timezone-safe date calculations. If date-fns-tz is not already imported in date-utils.ts, add it locally (no global changes needed elsewhere).
- getCustomMonthPeriods(months: number, monthStartDay: number) must keep its signature but return TZ-correct periods using the new anchor rule.
- Backend aggregator fetchUnifiedTransactions in src/lib/unified-transactions.ts must consume the same helper and perform comparisons with TZ-normalized datetimes.

---

Revision note (2025-12-01 15:00Z): Rewrote plan to comply with .agents/PLANS.md, adding required sections and detailed, self-contained instructions.
