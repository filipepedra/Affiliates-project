# Financial Snapshots

Financial snapshots are persisted per-user aggregates derived from
`UnifiedTransactions`. They are additive infrastructure for future weekly
analysis, Teller Agent, dashboards, and PFM features. Existing weekly WhatsApp
notifications still use `src/lib/notifications/weekly-snapshot` and do not read
from this table yet.

## Schema

Snapshots are stored in `user_financial_snapshots` through the Prisma model
`UserFinancialSnapshot`.

- Unique key: `userId + granularity + periodKey`.
- Granularities: `DAY`, `WEEK`, `MONTH`, `YEAR`.
- Metrics are stored in cents as `BigInt`: income, expenses, net cash flow,
  previous-period expense total, expense delta, and three-month monthly average.
- JSON payloads store category breakdown, account breakdown, future
  installments, and intra-period patterns.
- `schemaVersion` is `"2"`; version 2 groups bank-account breakdowns by internal `accountDbId` to preserve brand-scoped account identity.
- `computedAt` records when the row was rebuilt; `dataAsOf` records the latest
  transaction timestamp represented by the snapshot.

## Retention

The builder keeps the current period plus recent history:

- `DAY`: current day plus 29 previous days.
- `WEEK`: current ISO Monday-based week plus 11 previous weeks.
- `MONTH`: current month plus 11 previous months.
- `YEAR`: current year plus 3 previous years.

All period boundaries use `America/Sao_Paulo`. Weeks are ISO Monday to Sunday.
The first version intentionally ignores `User.monthStartDay`.

## Aggregation Rules

Version 2 reads from `UnifiedTransactions` for transaction data, and enriches
account metadata from `UserAccountAccess -> Account.brandName` and
`CreditCard.brandName`.

Excluded from snapshots (applied as `WHERE` filters on `UnifiedTransactions`):

- Investments (`isInvestment = true`).
- Bill payments (`isBillPayment = true`).
- Same-holder transfers (`sameHolder = true`).

Note: `ManualTransaction` rows are **not** filtered out — they appear in
`UnifiedTransactions` and are included in snapshots. Split-aware amount
adjustments are not yet implemented.

Amounts use `brazilianAmount ?? amount`, converted with
`Math.round(Math.abs(value) * 100)`. Categories use
`normalizeCategoryForDisplay()`, including the canonical uncategorized display
label.

Account breakdowns prefer `UnifiedTransactions.bankName`, then fall back to the
institution lookup built from `UserAccountAccess -> Account.brandName` (for
account transactions) and `CreditCard.brandName` (for credit-card transactions).
Bank-account rows are grouped by `UnifiedTransactions.accountDbId` when present,
with external `accountId` retained as display metadata/fallback. Credit-card rows
continue to group by their external credit-card account ID.

`futureInstallments` is computed only for `MONTH` and `YEAR` snapshots. It
queries `UnifiedTransactions` where `transactionDateTime >= periodEnd` and
`< periodEnd + 2 years`, filtered to `isInstallment = true` and
`creditDebitType = "DEBITO"`. Rows are grouped by category and defensively
deduped by `chargeIdentificator` when present.

`intraPeriodPattern` is computed only for `MONTH` and `YEAR` using four calendar
slots: `1-7`, `8-14`, `15-21`, and `22-end`.

## Rebuilds

The Inngest event is:

```ts
{
  name: "snapshot/rebuild.requested",
  data: {
    userId: string;
    reason: "user_created" | "sync_completed" | "daily_cron" | "manual_backfill";
    targetPeriods?: Array<{ granularity: SnapshotGranularity; periodKey: string }>;
  };
}
```

`build-user-financial-snapshot` rebuilds the requested target periods, or the
full retention window when no target list is provided. Rebuilds are idempotent
upserts and also clean rows outside the active retention window.

`daily-snapshot-rebuild` runs on its own daily cron (`30 7 * * *`) and is
registered by default only when `VERCEL_ENV=production`. Preview and local
deployments skip the cron unless `INNGEST_ENABLE_DAILY_SNAPSHOT=true` is set to
force registration. When registered, it enqueues rebuilds for users with at
least one `AUTHORISED` consent regardless of whether the daily Open Finance sync
is enabled. It batches Inngest events in chunks of up to 100 per `inngest.send`
call to avoid per-user round-trips at scale.

`build-user-financial-snapshot` remains event-driven and registered in all
environments.

Successful categorization finalization enqueues `sync_completed` rebuilds
non-fatally. If snapshot enqueue fails, the sync flow still completes and Sentry
receives a warning tagged with `domain=financial_snapshot`.

## Backfill

To enqueue one-time rebuilds for existing users with authorized Open Finance
data:

```bash
npm run snapshots:backfill -- --batch-size=100
```

Keep the Inngest worker running while executing it locally:

```bash
npx inngest-cli@latest dev -u http://localhost:3000/api/inngest
```

## Observability

Logs contain only safe operational fields: `userId`, `reason`, granularity or
period counts, duration, and row counts. Sentry captures unexpected builder,
cleanup, trigger, and cron failures with `domain=financial_snapshot` and stage
tags. Do not attach raw transactions, descriptions, CPF, account numbers,
tokens, or financial payload JSON.
