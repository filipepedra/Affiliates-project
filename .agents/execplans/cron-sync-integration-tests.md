# Cron sync integration tests for cursor scenarios

ExecPlan instructions: keep this document alive as work progresses (Progress, Surprises & Discoveries, Decision Log, Outcomes & Retrospective).

## Purpose / Big Picture

We already cover `sync-cursor.ts` with unit tests, but the async cron job that combines accounts/resets cursors needs smoke-level coverage so we can be confident the cursor logic behaves as expected (old transactions do not change the cursor, new ones advance it, null behaves as "never synced"). The tests should mock the Open Finance APIs, Prisma, and tooling, then run `performDailyTransactionSync` to verify cursor updates and summary stats.

## Progress

- [ ] Draft integration test harness that stubs Prisma, Open Finance APIs, Inngest, and Sentry so the cron job can run without real infrastructure.
- [ ] Add fixtures for account/transaction scenarios (only-old, new, null cursor) and assert cursor updates.
- [ ] Verify summary results and audit that no errors bubble up when all mocks resolve.
- [ ] Run relevant Jest subset.
- [ ] Document learnings or remaining gaps in this plan.

## Surprises & Discoveries

- None yet.

## Decision Log

- Chose to mock Prisma and external clients rather than bootstrapping an actual database to keep the test deterministic and fast.

## Outcomes & Retrospective

- To be filled after tests land.

## Plan of Work

1) Build mock perimeter
   - Provide a `jest.mock` for `@/open-finance/api`, `../prisma`, `../sync-new-unified-transactions`, `@/inngest/client`, and `@sentry/nextjs`.
   - Supply helper data for accounts and transactions.
2) Write integration test
   - Call `performDailyTransactionSync` inside the test file (`src/lib/__tests__/cron-sync.integration.test.ts`).
   - Assert `prisma.account.update` only advances `lastTransactionUpdate` when new data exists.
   - Confirm the `summary` shows 3 accounts processed and no failures.
3) Run `npm run test -- cron-sync.integration.test.ts` to verify.
4) Review and commit.

## Validation and Acceptance

- `performDailyTransactionSync` integrates with the mocked perimeter without throwing.
- `account.update` receives `lastTransactionUpdate` only for accounts with newer data or null cursor.
- Summary totals and success/failure counts reflect the fixtures.

## Idempotence and Recovery

- Tests rely on deterministic mocks; rerunning them should behave the same.

## Interfaces and Dependencies

- Omitted: real Prisma, Celcoin APIs, Inngest network. Mocks must satisfy just enough fields of `accountsApi.getTransactionsCurrent` results for cursor computation.
