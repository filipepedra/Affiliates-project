# Resources-First Sync Refactor (Remove Listing Endpoints Globally)

## Summary

Refactor Open Finance sync to discover accounts/cards only via `/resources`, then hydrate each resource via per-ID endpoints. Remove usage of `/accounts` and `/credit-card-accounts` listing endpoints from both pipeline and manual sync APIs. Ensure first-user access still bootstraps all entities and runs full transactions sync. Make `brandName`/`companyCnpj` nullable in DB and keep UI stable with serializer fallbacks.

## Scope

- In scope:
  - Sync pipeline (`syncUserPipeline` + `sync-steps`) for consents/accounts/cards/resources/transactions.
  - Manual sync endpoints (`POST /api/accounts`, `POST /api/credit-card/accounts`, `POST /api/credit-card/accounts/[accountId]`).
  - Prisma schema + migrations for `Resource`, `Account`, and `CreditCard`.
  - Serializer compatibility for nullable brand fields.
  - Tests and docs updates.
- Out of scope:
  - Frontend layout/UI redesign.
  - Changing transaction date semantics or categorization logic.
  - New cron schedule.

## Current State (grounded)

- `Resource` model exists but is not used as canonical inventory in sync.
- Fallback to `/resources` exists today only when listing endpoint fails (`LINK_NAO_ENCONTRADO`) and only updates existing account/card rows.
- First-time creation still depends on listing payloads (`brandName`, `companyCnpj`, and base fields).
- `Account.brandName/companyCnpj` and `CreditCard.brandName/companyCnpj` are currently required.
- UI logos come from `consent.organizationLogo`, not from account/card listing data.

## Target Behavior

1. For every authorized consent, sync resource inventory from `/resources`.
2. Build worksets from `Resource` where `status=AVAILABLE` and `type in {ACCOUNT, CREDIT_CARD_ACCOUNT}`.
3. Hydrate each resource via per-ID endpoint(s):
   - Account: `/accounts/{id}` + `/accounts/{id}/balances`.
   - Card: `/credit-cards-accounts/{id}` (+ payment methods from details response).
4. Upsert DB entities and then run transactions sync.
5. First access works without listing endpoints:
   - New resources are created from per-ID responses.
   - Transactions run in full mode when `lastTransactionSync` is null/stale.
6. Resources not present in latest snapshot are marked unavailable and excluded from daily transaction workset.

## Important API / Interface / Type Changes

- No public client API contract changes expected for `GET /api/accounts` and `GET /api/credit-card/accounts`.
- Internal behavior changes:
  - `POST /api/accounts`: switch from listing-based sync to resources-first sync.
  - `POST /api/credit-card/accounts`: same.
  - `POST /api/credit-card/accounts/[accountId]`: stop requiring listing fetch to get base fields.
- Prisma:
  - `Account.brandName` -> nullable
  - `Account.companyCnpj` -> nullable
  - `CreditCard.brandName` -> nullable
  - `CreditCard.companyCnpj` -> nullable
  - `Resource.resourceId` unique constraint replaced with composite `@@unique([consentId, resourceId])`
  - Add inventory-friendly index `@@index([consentId, type, status])`
- Serializers:
  - Accept nullable `brandName`.
  - Output stable `brandName` using fallback:
    - `brandName ?? consent.organizationName ?? "Banco"` (accounts/cards).

## Data Flow and Step-by-Step Implementation

1. Add resource inventory sync helper

- Input: `consentId`.
- Call `/resources`.
- Upsert rows by `(consentId, resourceId)` with `type`, `status`, `updatedAt`.
- Compute current snapshot IDs; mark previous rows from same consent not in snapshot as `UNAVAILABLE`.

2. Refactor account detail sync (`syncAccountDetailsForUser`)

- Remove `accountsApi.getAllAccounts` usage.
- For each consent with account permissions:
  - Read available account resources from DB snapshot (or directly from fresh API response in-memory).
  - For each `resourceId`:
    - Fetch `getAccountById(consentId, resourceId)` and `getBalance`.
    - Upsert `Account` with known detail fields.
    - Keep `brandName/companyCnpj` untouched if existing; otherwise null.
- Return synced account workset as today.

3. Refactor credit card detail sync (`syncCreditCardDetailsForUser`)

- Remove `creditCardsApi.getAllCreditCards` usage.
- For each consent with card permissions:
  - Iterate `CREDIT_CARD_ACCOUNT` resources with `AVAILABLE`.
  - Fetch `getCreditCardById(consentId, resourceId)`.
  - Upsert `CreditCard` fields from per-ID response.
  - Upsert/delete payment methods accordingly.
  - Keep nullable `brandName/companyCnpj` strategy.
- Return synced card workset.

4. Keep balances/bills/limits/transactions stages, but constrain workset by resources

- Accounts/cards used for transaction stages must be those with resource `AVAILABLE`.
- Preserve existing incremental/full logic and fallback behavior.

5. Manual endpoints migration

- `POST /api/accounts`: resources-first for selected consent.
- `POST /api/credit-card/accounts`: resources-first.
- `POST /api/credit-card/accounts/[accountId]`: direct by-ID sync (no listing query).

6. Serializer compatibility

- Update Zod schemas in account/card serializers to accept nullable `brandName`.
- Preserve response shape expected by hooks/components.

7. Telemetry/meta updates

- Add sync meta counters:
  - `resourcesSynced`
  - `resourcesAvailableAccounts`
  - `resourcesAvailableCards`
  - `resourcesUnavailable`
- Keep existing step error capture with `consentId/resourceId`.

## Failure Modes and Handling

- `/resources` failure (429/423/timeout):
  - Use last persisted resource inventory for that consent in current run.
  - Record warning-level telemetry.
- Per-ID detail failure:
  - Continue other resources; count as failed item in step stats.
- Missing permissions:
  - Skip respective resource types as currently done by permission gates.
- Empty inventory:
  - No account/card hydration; downstream stages operate over remaining DB fallback only when resource status allows.

## Product Analytics (optional)

- Event: `open_finance_resources_sync_completed`
  Properties: `userIdHash`, `consentsProcessed`, `resourcesSynced`, `availableAccounts`, `availableCards`, `unavailableCount`, `durationMs`
- Event: `open_finance_resource_hydration_failed`
  Properties: `resourceType`, `errorCode`, `consentIdHash`, `stage`

## Logs

- Sentry: unexpected API errors per stage (`/resources`, per-ID details, balances, bills, limits, transactions), with tags `userId`, `consentId`, `resourceId`, `stage`, `syncMode`.
- Logs: operational summaries (counts, mode selection, fallback usage, skipped resources, unavailable transitions), without sensitive payloads/PII.

## Documentation (optional)

- Update `/Users/thomasmachado/.codex/worktrees/3334/teller/docs/backend/sync-open-finance-data.md`:
  - New resources-first architecture.
  - First-access bootstrap behavior.
  - Removal of listing dependency.
- Update `/Users/thomasmachado/.codex/worktrees/3334/teller/docs/backend/open-finance/open-finance-transactions.md`:
  - Clarify listing endpoints are no longer used in sync strategy.
- Update `/Users/thomasmachado/.codex/worktrees/3334/teller/docs/README.md` only if doc names/locations change.

## Tests

- Unit tests (`src/open-finance/sync-steps.test.ts`):
  - Resources inventory upsert and unavailable marking.
  - Account/card sync from resources-only path (no listing calls).
  - First access: creates entities from per-ID and returns worksets.
  - Nullable brand fields handled without serializer failure.
- Integration tests (API routes):
  - `POST /api/accounts` resources-first behavior.
  - `POST /api/credit-card/accounts` resources-first behavior.
  - `POST /api/credit-card/accounts/[accountId]` without listing dependency.
- Migration safety tests:
  - Existing records with null brand/company values serialize correctly.
- Regression:
  - Existing transaction modes (`incremental`, `full`, `fallback_full`) unchanged.

## Validation and Acceptance

- Local run:
  - Start app and worker (`npm run dev` + `npx inngest-cli@latest dev -u http://localhost:<port>/api/inngest`).
  - Trigger sync for a user with authorized consent.
- Expected behavior:
  1. Sync job no longer calls listing endpoints.
  2. First access creates accounts/cards from resources + by-ID calls.
  3. Accounts/cards with `Resource.status != AVAILABLE` are not part of transaction sync.
  4. UI still shows bank logo/name (logo from consent; name fallback works when brand is null).
- Automated check:
  - Run `npm run test` and expect all existing tests plus new sync/resources tests passing; each new test fails before the change and passes after.
  - Run `npx tsc --noEmit` and expect zero type errors.

## Assumptions and Defaults

- Listing endpoint removal is global (pipeline + manual sync APIs).
- Keeping `brandName` in API responses is required for compatibility, but source can be fallback.
- No UI contract changes are desired.
- If `/resources` is temporarily unavailable, last persisted inventory is acceptable for continuity.
