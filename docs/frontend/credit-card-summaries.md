# Credit Card Summaries

## Overview

This document defines the canonical credit-card summary rule used by the Teller UI. The rule exists to keep the home dashboard, `/financas`, `/cartoes`, and `/admin/financas` aligned when a single credit-card account contains multiple bills, limit rows, or active payment methods.

The server serializes each credit-card account with two derived fields: `selectedBill` and `normalizedLimit`. Client components must consume these derived fields instead of recalculating totals from raw `bills[]` or `limits[]`.

## Diagram

```mermaid
flowchart LR
  A[Credit card account from Prisma] --> B[serializeCreditCard]
  B --> C[selectedBill]
  B --> D[normalizedLimit]
  C --> E[Home dashboard total bill]
  C --> F[/financas and /cartoes selected total bill]
  D --> G[Home dashboard total limit]
  D --> H[Shared selector per-card limit]
  B --> I[/admin/financas Cartoes tab]
```

## Derived fields

### `selectedBill`

- Source: raw `bills[]` for one credit-card account
- Rule: choose the bill with the greatest `dueDate`
- Client shape: `dueDate`, `billTotalAmount`, `billTotalAmountCurrency`
- Fallback: `null` when the card has no bills
- Consumer impact:
  - `/` uses the sum of all `selectedBill.billTotalAmount`
  - `/financas`, `/cartoes`, and `/admin/financas` use the same `selectedBill` for each row, while the top total reflects only the selected subset in the shared selector

### `normalizedLimit`

- Source: raw `limits[]` plus active `paymentMethod[]` for one credit-card account
- Rule:
  1. Keep only limit rows whose `identificationNumber` belongs to an active payment method on the same account.
  2. Sort the remaining rows with an explicit preference for `CREDITO_A_VISTA` + `CONSOLIDADO`, then by `limitAmount` descending and stable text/id tiebreakers.
  3. Deduplicate logical duplicates.
  4. Return the first remaining entry after deduplication.
- Client shape: `creditLineLimitType`, `consolidationType`, `limitAmount`, `limitAmountCurrency`
- Fallback:
  - `null` when there are no limits, or when active payment methods exist but none of them match any limit row
  - When `paymentMethod[]` is temporarily unavailable but `limits[]` still exist, normalize from the persisted limits instead of forcing `R$ 0,00`
- Sync contract: POST sync responses must serialize with the freshly synced payment methods so `normalizedLimit` matches the next GET response immediately

## Logical duplicate rule

Two limit rows are treated as duplicates when every persisted attribute matches except:

- `id`
- `identificationNumber`

This keeps repeated physical or virtual card rows from inflating the displayed limit while preserving truly different groups such as a separate `Limite Pix no Crédito`.

## Logging and error visibility

- Unexpected failures in bill or limit derivation are captured in Sentry with:
  - `feature=credit-card-summary`
  - `surface=credit-card-serialization`
  - `calculation=bill` or `calculation=limit`
- When at least one fetched account still has more than one logical limit group after normalization, the server emits one Sentry info message with aggregate counts only.
- Do not send raw financial values, card identifiers, or payment-method identifiers to logs/Sentry extras.

## Client contract

- Keep `bills[]`, `limits[]`, and `paymentMethods[]` in the serialized payload for compatibility.
- New UI work must prefer:
  - `selectedBill` for displayed bill totals
  - `normalizedLimit` for displayed card limits
- Do not sum raw `limits[]` directly in client components.
