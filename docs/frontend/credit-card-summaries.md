# Credit Card Summaries

## Overview

This document defines the canonical credit-card summary rule used by the Teller UI. The rule exists to keep the home dashboard, `/cartoes`, and `/admin/financas` aligned when a single credit-card account contains multiple bills, limit rows, or active payment methods.

The server serializes each credit-card account with two derived fields: `selectedBill` and `normalizedLimit`. Client components must consume these derived fields instead of recalculating totals from raw `bills[]` or `limits[]`.

## Diagram

```mermaid
flowchart LR
  A[Credit card account from Prisma] --> B[serializeCreditCard]
  B --> C[selectedBill]
  B --> D[normalizedLimit]
  C --> E[Home dashboard total bill]
  C --> F[/cartoes total bill]
  D --> G[Home dashboard total limit]
  D --> H[/cartoes per-card limit]
  B --> I[/admin/financas Cartoes tab]
```

## Derived fields

### `selectedBill`

- Source: raw `bills[]` for one credit-card account
- Rule: choose the bill with the greatest `dueDate`
- Fallback: `null` when the card has no bills
- Consumer impact:
  - `/` uses the sum of all `selectedBill.billTotalAmount`
  - `/cartoes` uses the same `selectedBill` for the top total and the per-card `Fatura`
  - `/admin/financas` inherits the same value because it reuses the shared credit-card serializer and `CreditCardsOverview`

### `normalizedLimit`

- Source: raw `limits[]` plus active `paymentMethod[]` for one credit-card account
- Rule:
  1. Keep only limit rows whose `identificationNumber` belongs to an active payment method on the same account.
  2. Deduplicate logical duplicates.
  3. If one logical group remains, use that group.
  4. If more than one logical group remains, keep the first group in V1.
- Fallback: `null` when there are no active payment methods, no limits, or no matching limit rows after filtering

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
- Internal logs may emit one aggregate info entry when at least one fetched account still has more than one logical limit group after normalization.
- Logs must include counts only. Do not log raw financial values, card identifiers, or payment-method identifiers.

## Client contract

- Keep `bills[]`, `limits[]`, and `paymentMethods[]` in the serialized payload for compatibility.
- New UI work must prefer:
  - `selectedBill` for displayed bill totals
  - `normalizedLimit` for displayed card limits
- Do not sum raw `limits[]` directly in client components.
