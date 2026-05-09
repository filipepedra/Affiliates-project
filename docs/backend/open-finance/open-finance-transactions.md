# Open Finance transaction endpoints

## Overview

This document enumerates the Open Finance transaction endpoints we call (accounts and credit cards), the allowed date windows, and the monthly quota buckets. It’s the reference for designing sync strategies (cron vs full resync) without burning the historical quota.

This document inventories every transaction endpoint we use, explains the allowed date windows, and reminds the monthly operational limits defined by Open Finance Brasil (bucket by CPF/CNPJ + institution + product). Focus: **accounts** and **credit cards** as used by `cron-sync`, `sync:user`, and public APIs.

## Transaction access endpoints

The endpoints below follow the official Open Finance v2.3.x specification. Limits match the Brazilian network’s operational table and provider docs (e.g., Belvo). See: [Belvo limits](https://developers.belvo.com/products/aggregation_brazil/aggregation-brazil-data-retrieval-limits), [Open Finance Brasil docs](https://openfinancebrasil.atlassian.net/wiki/spaces/OF/pages/387514804), and [Operational limits reference](https://openfinancebrasil.atlassian.net/wiki/spaces/OF/pages/17924220/Limites+operacionais).

| Endpoint                                                                               | Product     | Date window                   | Monthly limit   | Notes                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------- | ----------- | ----------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/accounts/v2/accounts/{accountId}/transactions`                                       | Account     | Up to 365 days of history     | 8 calls/month   | Used by `sync:user`; returns `bookingDate`/`transactionDateTime`; consumes the historical bucket.                                                                                                                                                                                                                                 |
| `/accounts/v2/accounts/{accountId}/transactions-current`                               | Account     | Last ~6 days (short window)   | 240 calls/month | High-frequency endpoint used by cron for recent days; only “current” entries.                                                                                                                                                                                                                                                     |
| `/credit-cards-accounts/v2/accounts/{creditCardAccountId}/transactions`                | Card        | Up to 365 days of history     | 8 calls/month   | Used by `sync:user` with `fromTransactionDate`/`toTransactionDate`; spends one historical slot.                                                                                                                                                                                                                                   |
| `/credit-cards-accounts/v2/accounts/{creditCardAccountId}/transactions-current`        | Card        | Last ~6 days (short window)   | 240 calls/month | First choice for cron; short window avoids burning historical bucket.                                                                                                                                                                                                                                                             |
| `/credit-cards-accounts/v2/accounts/{creditCardAccountId}/bills/{billId}/transactions` | Card (bill) | That bill cycle (~30–40 days) | 30 calls/month  | Used in 2 cases: (1) cron/incremental fallback when `transactions-current` returns empty for a card with known bills, and (2) bill-id reconciliation after syncing new bills. Both paths skip bills older than the internal 40-day due-date window when the bill due date is known; expected out-of-window 422s are warning-only. |

## Usage buckets (Open Finance Brasil)

- **Short window** (≈ up to 6 days): `transactions-current`; up to **240 calls/month** per CPF/CNPJ.
- **Historical** (>6 days up to 365 days): `/transactions` and `/bills/{billId}/transactions`; up to **30 calls/month**, so `sync:user` runs sparingly.

## How these endpoints are used internally

1. `sync:user` uses only historical endpoints (`/accounts/.../transactions` and `/credit-cards-accounts/.../transactions`) with ranges up to 12 months, consuming one of the 30 monthly slots per CPF/CNPJ. **Important:** account transactions use `fromBookingDate`/`toBookingDate` query params; credit card transactions use `fromTransactionDate`/`toTransactionDate` — the names differ between products. Credit-card historical `/transactions` requests format both date bounds in Brazil-local calendar days (`America/Sao_Paulo`) so UTC midnight production runs do not invert or push the Open Finance window into tomorrow in Brazil. After saving `creditCardTransaction`, it transforms into `UnifiedTransactions`; `billPostDate` may set a future `transactionDate` for installments.
2. Cron first tries `/transactions-current` (240/month). If empty, it fetches `/bills/{billId}/transactions`, which consumes the historical bucket. The bill fallback skips known out-of-window bills by due date and treats provider 422 `outside the transaction query limit` responses as expected warnings rather than sync errors. All results flow through `transformCreditCardTransaction`, which prefers `billPostDate` for `A_PRAZO` purchases. Additionally, when the credit-card transactions sync sees that the card is otherwise fresh but the gap between `lastTransactionUpdate` and `today - freshnessDays` exceeds `freshnessDays`, it promotes the sync to full to recover any missed transactions. After a recovery full sync that returns no new data, `lastTransactionUpdate` advances to `today - freshnessDays` so the recovery doesn't re-fire on the next run.
3. Limits are enforced per CPF/CNPJ + product + institution. Hitting the limit cap blocks the corresponding endpoint until the first day of the next month. Re-running `sync:user` on the same CPF before that burns another slot, so we run it cautiously.

Credit-card `transactionId` is not treated as the only durable identity for every provider. Itaú has been observed returning the same real purchase under different `02A...` and `02F...` transaction IDs across card endpoints; sync therefore stores a provider-scoped `providerDedupeKey` and preserves all aliases in `providerTransactionIds`. Non-Itaú cards keep the raw `transactionId` as their provider dedupe key.

## Quick notes

- Limits are counted per CPF/CNPJ + institution + product; hitting them blocks until the next month.
- “Recent” windows (≤6 days) use the high-frequency bucket (240/month); anything larger uses the historical bucket (30/month).
- `sync:user` relies on historical endpoints (30-slot or 8-slot bucket). Cron tries `transactions-current` first, then falls back to bills, returning to the historical bucket.

## Quick recommendations

- Prefer `/transactions-current` for frequent sync (cron) and reserve `/transactions`/`bills/{billId}/transactions` for full resyncs or when recent data is missing—saves monthly quota.
- Detail hydration endpoints (`/accounts/{id}` and `/credit-cards-accounts/{id}`) now follow a global 7-day freshness window for all triggers (`CLIENT`, `CRON`, `SCRIPT`), reducing unnecessary detail calls while keeping balance/transaction sync cadence.
- Document for data teams that `billPostDate` can be months ahead; if they need purchase date, they must adjust `getTransactionDate`. The quota impact is the same because the data already came from the API.

## Date fields (app contract)

- `transactionDateTime`: always the purchase/authorization timestamp coming from the provider.
- `billPostDate`: only for credit-card installments; when present it is the financial date (month of the bill).
- `transactionDate` (stored in `UnifiedTransactions`): normalized date used by the backend—equals `billPostDate` for installments and `transactionDateTime` otherwise.
- `dateTime` in serialized responses: today we surface `transactionDate` for unified transactions so UI/analytics get the financial date; bank-only serializers still emit the purchase date. If we ever need both views, add a second explicit field (`purchaseDateTime`/`billingDate`) instead of overloading `dateTime`.

## `/cartoes` statement mode

- `/cartoes` and the admin finances card view now read the statement list from `/api/unified-transactions` and `/api/admin/unified-transactions` with `view=transactions`, `statementMode=1`, `creditCardAccountIds[]=<selected-card-id>` as the primary filter shape, `limit`, and optional `cursor`. The singular `creditCardAccountId` remains a backward-compatibility fallback only.
- In statement mode, the backend filters unified rows to `sourceType="credit_card"` and the selected card account, then hides any row whose `transactionDate` is after the end of the current day in `America/Sao_Paulo`.
- The transactions response keeps `transactions` and `totalTransactions`, and now also returns `pagination.hasMore` plus `pagination.nextCursor` so the frontend can load the statement incrementally while preserving newest-first order.
- This keeps the card header on the existing card-specific sources while the statement list follows unified financial dates for installments and posted refunds.

_Official links checked in November 2025; consult Open Finance Brasil for future updates._
