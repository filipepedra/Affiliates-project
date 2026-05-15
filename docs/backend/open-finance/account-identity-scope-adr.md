# ADR: Bank Account Identity Scope

## Status

Accepted for issue #913.

## Context

Open Finance bank account resource identifiers are provider-facing external IDs. Treating `Account.accountId` as globally unique can merge accounts when different institutions emit the same external account ID. At the same time, the product must preserve joint/shared account behavior: if the same institution and the same external account are seen by more than one user, those users should share the canonical account row through separate `UserAccountAccess` rows.

## Decision

Bank account identity is scoped by `Consent.brandId + Account.accountId`.

- `Account.id` is the internal account selector for browser/API flows.
- `Account.accountId` remains the external Open Finance account ID for provider calls, display, and debug compatibility.
- `Account.brandId` stores the owner institution scope copied from the consent that discovered the account.
- `UserAccountAccess.accountDbId` links users to the internal `Account.id`; `UserAccountAccess.accountId` is retained as denormalized external metadata.
- `Transaction.accountDbId` scopes persisted bank transactions to the internal account while preserving the external `accountId` field.
- `UnifiedTransactions.accountDbId` scopes account-source projection and account filters to the internal account.

## Alternatives considered

### Global `accountId`

Rejected because two institutions can emit the same external account ID. A global unique key can merge balances, transactions, and access links across banks.

### `userId + accountId`

Rejected because it breaks legitimate shared/joint account behavior. Two users seeing the same institution account would create duplicate canonical account rows, fragmenting balances and provider transaction dedupe.

### `brandId + accountId + userId`

Rejected for the same joint-account reason as `userId + accountId`; `UserAccountAccess` is the correct user-level ownership boundary.

## Migration preconditions

Before applying the schema migration in production, run read-only checks and require:

1. zero account-linked `UserAccountAccess` rows whose linked `Consent.brandId` is null;
2. zero existing external `accountId` values linked to more than one distinct `brandId`;
3. all existing `Transaction` and account-source `UnifiedTransactions` rows can be backfilled from their linked `Account` row;
4. zero duplicate manual `UnifiedTransactions` projections exist for the same `userId + sourceType + transactionId`.

The migration intentionally raises deploy-blocking errors if these invariants are violated.

Legacy `Account` rows with no `UserAccountAccess` are preserved under a synthetic `legacy-orphan:<account.id>` brand scope instead of being deleted. They remain invisible to users because access is still controlled by `UserAccountAccess`, but any historical `Transaction` rows can continue to reference their original account during and after the migration.

## Runtime behavior

During account sync, a missing consent `brandId` is treated as a non-fatal account-resource failure and captured as a Sentry warning with non-PII context. The affected account is skipped while the rest of the sync can continue.

Open Finance calls still use the external account ID (`Account.accountId`). Authorization and database writes use the internal account ID (`Account.id` / `accountDbId`).

## Public API contract

Account detail subroutes such as `/api/accounts/[accountId]/balances` now expect `[accountId]` to be the internal `Account.id`, not the external Open Finance `Account.accountId`. Clients that keep using the external provider ID will fail the `UserAccountAccess.userId_accountDbId` lookup and receive `404`.

## Deploy notes

The Prisma migration is intentionally blocking and performs full-table backfills/index changes on `Transaction` and `UnifiedTransactions`. For large production tables, schedule an explicit maintenance window or split the rollout into an operator-run migration plan (nullable column, batched backfill, validated constraints, and concurrent indexes) before applying equivalent DDL.

The `(accountDbId, providerDedupeKey)` unique index now enforces account-scoped provider alias dedupe at the database layer; the Itaú alias guard remains app-level matching logic, but duplicate canonical writes are constrained by the DB. Manual unified projections keep a separate partial unique index on `userId + sourceType + transactionId` because their `accountId`/`accountDbId` fields are null.

## Rollback notes

Rollback is constrained after data is written with multiple rows sharing the same external `accountId` across brands. Dropping `brandId` scoping would require first proving there are no cross-brand collisions or consolidating rows manually. Public browser selectors should not be rolled back to external IDs once clients depend on internal `Account.id`.
