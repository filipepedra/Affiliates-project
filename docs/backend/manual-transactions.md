# Manual Transactions Backend

## Overview

This document describes the backend manual transaction flow introduced for expense and income entries. It covers the Prisma model, validation rules, CRUD API, unified transaction projection, and how manual items participate in split eligibility and existing finance reads. The backend supports both standalone manual creation through `/api/manual-transactions` and persist-on-confirm manual creation through `/api/transaction-splits` for the split add-item drawer. There is no Open Finance sync coupling and no async categorization pipeline for manual entries.

## Diagram

```mermaid
flowchart LR
  FinanceClient["/financas authenticated client"] --> ManualAPI["/api/manual-transactions"]
  SplitClient["Split add-item drawer"] --> SplitAPI["/api/transaction-splits source=manual"]
  ManualAPI --> Validation["Zod payload and query validation"]
  SplitAPI --> Validation
  Validation --> Service["src/lib/manual-transactions.ts"]
  Service --> Manual["ManualTransaction"]
  Service --> Unified["UnifiedTransactions"]
  Unified --> FinanceReads["/api/unified-transactions\n/api/admin/unified-transactions\n/api/unified-transactions-recent"]
  FinanceReads --> SplitEligibility["eligibleOnly split queries"]
```

## Scope

- Adds a first-class `ManualTransaction` origin in Prisma.
- Stores manual expenses and income directly under the authenticated user.
- Projects each active manual record into `UnifiedTransactions` in the same database transaction.
- Exposes CRUD routes under `/api/manual-transactions`.
- Exposes a transaction-scoped creation helper for split creation so manual rows can be inserted only when the split is confirmed.
- Extends unified transaction serialization with manual metadata.

Out of scope:

- Open Finance synchronization
- Inngest jobs or categorization fanout
- Recurrence, reconciliation, attachments, or account-balance modeling

## Data Model

`ManualTransaction` stores the source record:

- `id`
- `createdAt`
- `updatedAt`
- `deletedAt`
- `userId`
- `creditDebitType`
- `description`
- `amount`
- `currency`
- `transactionDateTime`
- `category`

Implementation details:

- `creditDebitType` reuses Prisma's `TransactionCreditDebitType`
- V1 always persists `currency = "BRL"`
- soft delete happens only on `ManualTransaction`
- the related `UnifiedTransactions` row is physically removed on delete

## Validation Rules

Validation lives in `src/lib/validations/manual-transactions.ts`.

Create/update payload rules:

- `type` must be `expense` or `income`
- `amount` must be greater than zero
- `amount` must have at most two decimal places
- `dateTime` must be a valid date and cannot be in the future
- `description` is trimmed, required, and capped at 255 characters
- `category` is required and normalized through the shared category alias helpers
- expense payloads accept only canonical expense categories
- income payloads accept only canonical income categories

List query rules:

- `type` is optional and accepts `expense` or `income`
- `from` and `to` are optional ISO-compatible dates
- `from` cannot be after `to`
- `limit` defaults to 50 and is capped at 100
- `cursor` is an opaque base64 cursor built from `transactionDateTime` plus `id`

## CRUD API

All routes use the existing `{ success, data, error }` response envelope.

### `POST /api/manual-transactions`

Creates a manual transaction for the authenticated user.

Request body:

- `type`
- `amount`
- `dateTime`
- `description`
- `category`

Behavior:

- validates and normalizes payload
- persists the manual row
- creates the corresponding unified projection
- returns the serialized manual transaction with normalized category/type

This endpoint persists immediately. It is used by the standalone `/financas` manual transaction drawer.

Manual creation inside the split add-item drawer does not call this endpoint. The split drawer sends an embedded manual payload to `POST /api/transaction-splits` with `source: "manual"`, and the manual row plus unified projection are created only inside the same DB transaction that creates the split.

### `GET /api/manual-transactions`

Lists the authenticated user's non-deleted manual transactions.

Supported query params:

- `type`
- `from`
- `to`
- `limit`
- `cursor`

Date-only filters are accepted. `from=YYYY-MM-DD` starts at the beginning of that day, and `to=YYYY-MM-DD` includes the full end day.

Response data:

- `transactions`: serialized manual transactions
- `nextCursor`: opaque cursor or `null`

### `GET /api/manual-transactions/[id]`

Returns a single manual transaction if it belongs to the authenticated user and is not soft-deleted.

### `PATCH /api/manual-transactions/[id]`

Updates one or more fields on the manual transaction and rewrites the unified projection in the same DB transaction. If the transaction is already referenced by a `TransactionSplit` or `SplitSettlement`, the API returns `409` instead of mutating split or settlement history in place.

### `DELETE /api/manual-transactions/[id]`

Soft-deletes the source record and deletes the unified projection.

## Unified Projection Contract

Projection logic lives in `src/lib/manual-transactions.ts`.

Each active manual transaction becomes one `UnifiedTransactions` row with:

- `sourceType = "manual"`
- `transactionId = ManualTransaction.id`
- `transactionType = "MANUAL"`
- `transactionName = description`
- `transactionDate = transactionDateTime`
- `transactionDateTime = transactionDateTime`
- `creditDebitType = DEBITO | CREDITO`
- `amount = brazilianAmount = amount`
- `sameHolder = false`
- `isBillPayment = false`
- `isInvestment = false`
- `isInstallment = false`
- `category = normalized category`
- computed `monthYear`, `dayOfWeek`, and `amountAbs`

Consistency rules:

- create: manual row and unified row are inserted together
- split create: manual row, unified row, checkpoint rollback, split participants, and checkpoint recompute are committed or rolled back together by `POST /api/transaction-splits`
- update: manual row and unified row are updated together
- delete: manual row is soft-deleted and the unified row is removed
- split create from the add-item drawer still happens only on the final split confirmation; closing the drawer before confirm does not persist the manual row or split

If the unified projection is unexpectedly missing during update/delete, the service throws `ManualTransactionInvariantError`.

## Unified Reads And Split Eligibility

Manual rows are exposed through the existing unified transaction readers instead of a parallel API path.

The following reads now include manual entries automatically because they already consume `UnifiedTransactions`:

- `/api/unified-transactions`
- `/api/admin/unified-transactions`
- `/api/unified-transactions-recent`

Serialized unified transactions now expose:

- `sourceType`
- `isManual`
- `manualTransactionId`

The external transaction `id` remains the unified row id. For manual entries, `manualTransactionId` exposes the origin id from `ManualTransaction`.

Because manual rows are projected as regular non-credit-card unified entries, they remain eligible for split flows when `eligibleOnly=1` is used and the row is not already split or settled.

In the split add-item flow, manual `expense` entries map to `DEBITO` and may now persist with exactly one positive participant when that participant is not the payer. Manual `income` entries remain `CREDITO` and still require more than one positive participant after normalization.

## Observability

Error handling follows the repository rules:

- user-facing route errors stay in Portuguese
- internal logs stay in English
- logs include operation, ids, type, category, and source
- logs do not include raw descriptions or other sensitive payload fields

Sentry captures:

- unexpected route/service failures
- projection invariant failures (`ManualTransactionInvariantError`)

Not emitted for manual transactions:

- `SyncJob`
- Inngest work
- `transaction/categorize.requested`

## Tests And Validation

Implemented coverage includes:

- payload validation and query parsing tests
- serializer regression for manual metadata
- unified transaction query regression proving manual metadata is exposed
- DB route specs for collection/detail CRUD plus unified projection lifecycle

Expected validation commands:

- `npx prisma generate`
- `npx tsc --noEmit`
- `npm run test -- --runTestsByPath src/lib/validations/manual-transactions.test.ts src/lib/__tests__/transaction-serializer.test.ts src/lib/__tests__/unified-transactions-query.test.ts src/components/__tests__/recent-transactions-list.test.tsx`
- `RUN_DB_TESTS=true npm run test -- --runTestsByPath 'src/app/api/manual-transactions/route.test.ts' 'src/app/api/manual-transactions/[id]/route.test.ts'`

If the configured database does not yet have the `ManualTransaction` table, the DB specs and authenticated smoke validation will stay blocked until the new migration can be applied successfully.
