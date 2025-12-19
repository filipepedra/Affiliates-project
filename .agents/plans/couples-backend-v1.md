# Implement expense splitting backend (groups + transaction splits)

This Plan is a living document. The sections `Progress`, `Surprises & Discoveries`, `Decision Log`, and `Outcomes & Retrospective` must be kept up to date as work proceeds.

PLANS.md is located at `.agents/PLANS.md` from the repository root and this document must be maintained in accordance with it.

## Purpose / Big Picture

After this change, a user can create expense-sharing groups, invite members by email, and split an existing unified transaction into percentage shares. These splits are stored alongside the transaction data without mutating bank data, and can be queried and verified through new API endpoints. A human can prove this works by creating a group, inviting a member, accepting the invite, creating a split for a known unified transaction, and observing the split and participant records via API responses.

## Progress

- [x] (2025-12-19 00:00Z) Draft plan created; no implementation has started.
- [x] (2025-12-19 02:00Z) Milestone 1 completed: migrations added and applied after resolving local DB drift.
- [x] (2025-12-19 00:40Z) Milestone 2 completed: validation schemas and split helper utilities added.
- [x] (2025-12-19 01:05Z) Milestone 3 completed: group + invitation APIs.
- [x] (2025-12-19 01:10Z) Milestone 4 completed: transaction split APIs.
- [x] (2025-12-19 01:35Z) Milestone 5 completed: tests updated and `npm run test` passes.
- [x] (2025-12-19 01:25Z) Milestone 6 completed: documentation added and maps updated.

## Surprises & Discoveries

- Observation: None yet.
  Evidence: N/A.

- Observation: `prisma migrate dev` failed due to local DB drift and a missing migration directory (`20251209152000_sync_trigger_client`).
  Evidence: `npx prisma migrate dev --name add-expense-splitting` reported a missing migration and asked to reset the DB.

- Observation: `npm run test` failed on `src/app/api/llm-data/__tests__/route.test.ts` with a date string vs Date mismatch (pre-existing suite).
  Evidence: `Expected: \"2025-01-15T00:00:00.000Z\"; Received: 2025-01-15T00:00:00.000Z`.

- Observation: Drift required a local `prisma migrate reset` and recreating the missing sync trigger migrations before `add-expense-splitting` could apply.
  Evidence: `prisma migrate reset --force` succeeded and `20251219203808_add_expense_splitting` was created/applied.

## Decision Log

- Decision: Use `defaultWeight` on group members and store `shareBps` plus `shareAmountCents` snapshots in split participants.
  Rationale: Default weights make subset renormalization easy, while snapshots preserve historical splits if group defaults change later.
  Date/Author: 2025-12-19 / Codex.

- Decision: Keep `MANUAL` in the `SyncTrigger` enum for production safety while adding `CLIENT` and switching the default to `CLIENT`.
  Rationale: Production currently uses `MANUAL` as the enum default; removing it would require an enum rebuild. Keeping it reduces risk while we transition usage.
  Date/Author: 2025-12-19 / Codex.

- Decision: Use `GroupInvitation` with email + token and accept by token.
  Rationale: Enables inviting users who do not exist yet and decouples invites from user IDs until acceptance.
  Date/Author: 2025-12-19 / Codex.

- Decision: Soft delete for groups and splits, and soft leave for members.
  Rationale: Preserves historical data and avoids data loss in financial history.
  Date/Author: 2025-12-19 / Codex.

- Decision: Enforce eligibility checks for split creation in the backend.
  Rationale: Prevents invalid splits even if UI filtering fails.
  Date/Author: 2025-12-19 / Codex.

- Decision: Do not add `splitId`/`hasSplit` columns to `UnifiedTransactions`.
  Rationale: Relationship already encoded by `TransactionSplit` with a unique FK; avoids inconsistent duplication.
  Date/Author: 2025-12-19 / Codex.

- Decision: Provide full CRUD-style APIs for groups and splits (with soft delete) plus invite/accept endpoints.
  Rationale: Backend should be complete even before UI to enable future UI work and integrations.
  Date/Author: 2025-12-19 / Codex.

## Outcomes & Retrospective

- All backend functionality for expense splitting is implemented with tests and documentation; migrations are now in sync locally. The remaining work is to keep the plan updated as future changes occur and to integrate UI.

## Context and Orientation

This repository is a Next.js app with API routes under `src/app/api`. Prisma is used for database access; the schema is defined in `prisma/schema.prisma` and the Prisma client is instantiated in `src/lib/prisma.ts`. Unified banking transactions are stored in `UnifiedTransactions` (Prisma model) and are served by functions in `src/lib/unified-transactions.ts` and the route `src/app/api/unified-transactions/route.ts`.

The goal is to add a backend-only feature for expense splitting. The new data model introduces groups (`Group`), membership (`GroupMember`), invitations (`GroupInvitation`), and transaction splits (`TransactionSplit` and `TransactionSplitParticipant`). These models must be created in Prisma and exposed via new API routes. We will not add any UI. We will also add validation schemas and tests in the existing Jest setup (`npm run test`).

Terminology used in this plan:

- “Unified transaction”: A row in the `UnifiedTransactions` table representing a normalized transaction across sources. We never mutate these rows for splitting.
- “Split”: A record that references a unified transaction and stores who shares it and by what percent.
- “ShareBps”: The percentage share expressed in basis points (0–10000). For example, 50% is 5000.
- “ShareAmountCents”: The split amount in cents calculated from the transaction amount at the time of split. This is a snapshot for history.
- “Soft delete”: Keeping a row but marking it as inactive (for example, `deletedAt` or `voidedAt` timestamps).

## Plan of Work

This work will be delivered in milestones so each step is verifiable and safe. The steps assume the working directory is the repo root `/Users/thomasmachado/Github/worktrees/couples-v1`.

### Milestone 1: Data model + migrations

Goal: Add new Prisma models for groups, members, invitations, and transaction splits with correct relations and constraints. By the end, `prisma/schema.prisma` will define all new tables and indices, and a Prisma migration will exist.

Work:

- Edit `prisma/schema.prisma` to add the following models and relations. Keep names stable and use snake_case only for DB column names if needed.

  Models to add (describe, not code):

  1) `Group`
     - `id` (cuid), `name`, `icon`, `createdAt`, `updatedAt`, `deletedAt` (nullable)
     - `createdByUserId` (string) referencing `User.id`
     - relations: `members`, `invitations`, `splits`
     - indexes: `@@index([createdByUserId])`, `@@index([deletedAt])`

  2) `GroupMember`
     - `id` (cuid)
     - `groupId`, `userId`
     - `role` enum: `OWNER | MEMBER`
     - `status` enum: `INVITED | ACTIVE | LEFT`
     - `defaultWeight` (int, default 1)
     - `joinedAt` (nullable), `leftAt` (nullable)
     - relations: `group`, `user`
     - constraints/indexes: `@@unique([groupId, userId])`, `@@index([groupId, leftAt])`, `@@index([userId])`

  3) `GroupInvitation`
     - `id` (cuid)
     - `groupId`
     - `email`
     - `token` (unique string)
     - `status` enum: `PENDING | ACCEPTED | DECLINED | EXPIRED`
     - `invitedByUserId` (string)
     - `createdAt`, `updatedAt`, `expiresAt` (nullable)
     - relations: `group`, `invitedBy`
     - indexes: `@@index([email])`, `@@index([status])`, `@@index([groupId])`

  4) `TransactionSplit`
     - `id` (cuid)
     - `unifiedTransactionId` (string, unique)
     - `groupId`
     - `createdByUserId`
     - `createdAt`, `updatedAt`, `voidedAt` (nullable)
     - relations: `group`, `createdBy`, `participants`, `unifiedTransaction` (relation to `UnifiedTransactions`)
     - indexes: `@@index([groupId])`, `@@index([createdByUserId])`, `@@index([voidedAt])`

  5) `TransactionSplitParticipant`
     - `id` (cuid)
     - `transactionSplitId`
     - `userId`
     - `shareBps` (int)
     - `shareAmountCents` (int)
     - `createdAt`
     - relations: `transactionSplit`, `user`
     - constraints/indexes: `@@unique([transactionSplitId, userId])`, `@@index([userId])`

  Enums to add:

  - `GroupRole` = `OWNER`, `MEMBER`
  - `GroupMemberStatus` = `INVITED`, `ACTIVE`, `LEFT`
  - `GroupInvitationStatus` = `PENDING`, `ACCEPTED`, `DECLINED`, `EXPIRED`

- Add relations to `User` and `UnifiedTransactions` models to reference the new tables. In `User`, add fields like `groups`, `groupMemberships`, `groupInvitationsSent`, `transactionSplitsCreated`, `transactionSplitParticipants` (names can vary but must be consistent in Prisma). In `UnifiedTransactions`, add a relation to `TransactionSplit` if needed for Prisma to connect by `unifiedTransactionId`.

- Create a migration by running Prisma migration commands (use local workflow). The result should include SQL migration files in `prisma/migrations`.

Acceptance for Milestone 1:

- Prisma schema has new models and enums.
- `npm run db:generate` succeeds.
- A new migration exists and references the new tables.

### Milestone 2: Validation schemas and shared helpers

Goal: Add input validation and shared calculation helpers for splits and invites. By the end, API handlers can re-use these helpers.

Work:

- In `src/lib/validations/`, create new Zod schemas for:
  - Creating a group (name, icon)
  - Updating a group (name/icon optional)
  - Inviting by email
  - Accepting invite by token
  - Creating split (unifiedTransactionId, groupId, participants list, optional `useDefaultWeights`)
  - Optional: list filters (status, pagination)

- In `src/lib/` create a helper module, e.g. `src/lib/transaction-splits.ts`, with functions for:
  - `calculateShareBpsFromWeights(weights)` returning normalized shareBps that sum to 10000.
  - `calculateShareAmounts(totalCents, shareBpsList)` returning shareAmountCents list; ensure the last participant is adjusted to make the sum exact.
  - `assertEligibleUnifiedTransaction(transaction)` enforcing: `creditDebitType === 'DEBITO'`, `isInstallment === false`, `isBillPayment === false`, `isInvestment === false`.

Define these functions in plain TypeScript with clear signatures and a few inline comments for rounding rules.

Acceptance for Milestone 2:

- Zod schemas exist and compile.
- Helper functions can be imported by API routes.

### Milestone 3: Group and invitation APIs

Goal: Implement API routes for group CRUD, member management, and invitation flows. By the end, a user can create a group, invite by email, list pending invites, accept, and list group members.

Work:

- Create API routes under `src/app/api`:

  1) `src/app/api/groups/route.ts`
     - `POST`: create group with `name`, `icon`, set `createdByUserId` to current user, create `GroupMember` for creator as `OWNER` + `ACTIVE` with `joinedAt`.
     - `GET`: list groups where current user is an `ACTIVE` member and group `deletedAt` is null.

  2) `src/app/api/groups/[groupId]/route.ts`
     - `GET`: fetch group details and active members.
     - `PATCH`: update group name/icon (only OWNER).
     - `DELETE`: soft delete group (only OWNER), set `deletedAt`.

  3) `src/app/api/groups/[groupId]/members/route.ts`
     - `GET`: list members (active + invited).
     - `POST`: invite by email: create `GroupInvitation` with `token`, `status=PENDING`, `invitedByUserId`.
     - `DELETE`: remove member (set status=LEFT, leftAt) (OWNER only).

  4) `src/app/api/group-invitations/route.ts`
     - `GET`: list pending invites for current user’s email (email from user record).

  5) `src/app/api/group-invitations/accept/route.ts`
     - `POST`: accept invite by token: mark invitation as `ACCEPTED`, create or update `GroupMember` to `ACTIVE` (joinedAt), and ensure the user is part of group.
     - If user already has membership (ACTIVE), treat as idempotent.

- Use `auth()` to get `clerkId`, then lookup user in `User` table. If missing, return 404.

- Permission enforcement:
  - OWNER can update/delete group, invite/remove members.
  - MEMBER can only list group and members.

- When inviting by email, do not require a user to exist; allow creation of invitation by email only.

Acceptance for Milestone 3:

- Using authenticated requests, a user can create a group and list it.
- Invites can be created and listed by the invited user’s email.
- Accepting an invite creates/activates membership.
- Group deletion is soft and removed from list results.

### Milestone 4: Transaction split APIs

Goal: Implement APIs to create and list splits, and to void (soft delete) a split. By the end, splitting a unified transaction creates a split and participant records with calculated shares.

Work:

- Create API routes:

  1) `src/app/api/transaction-splits/route.ts`
     - `POST`: create a split.
       - Validate payload with Zod.
       - Fetch `UnifiedTransactions` by `unifiedTransactionId` and ensure it belongs to current user.
       - Run `assertEligibleUnifiedTransaction`.
       - Ensure group exists and user is ACTIVE member of the group.
       - Ensure group has at least 2 ACTIVE members (per requirement).
       - If payload includes `shareBps`, validate sum=10000.
       - If payload uses `useDefaultWeights`, compute `shareBps` by member default weights for selected participants.
       - Calculate `shareAmountCents` based on the unified transaction amount. Use cents derived from `brazilianAmount` if present, else `amount`.
       - Create `TransactionSplit` and `TransactionSplitParticipant` records in a transaction.
       - Enforce uniqueness: if a split already exists for the transaction, return 409.

     - `GET`: list splits created by the current user or for groups the user is a member of (define filter and document). Use query params for optional `groupId` and pagination.

  2) `src/app/api/transaction-splits/[splitId]/route.ts`
     - `GET`: fetch split details + participants.
     - `DELETE`: soft delete (set `voidedAt`). Only creator or group OWNER can void.

- Ensure responses include enough data for future UI: group name, participants with user names/emails, and the unified transaction basic fields.

Acceptance for Milestone 4:

- A valid split can be created and returns 201 with participants and shares.
- Invalid splits (installment/refund/investment/bill payment) return 400 with clear error.
- A split can be fetched and voided; a voided split is excluded from list by default.

### Milestone 5: Tests

Goal: Add Jest tests that validate split creation and eligibility rules.

Work:

- Add a new test file in `src/lib/__tests__/transaction-splits.test.ts` or similar.
- Mock Prisma where appropriate (follow existing patterns in `cron-sync.integration.test.ts`).
- Include tests for:
  - Eligibility checks reject non-DEBITO, installment, bill payment, investment.
  - `calculateShareBpsFromWeights` sums to 10000 and renormalizes subset.
  - `calculateShareAmounts` sums to total and handles rounding.
  - Validation schema rejects invalid payloads (missing fields, shareBps sum not 10000, less than 2 participants).

Acceptance for Milestone 5:

- `npm run test` passes and new tests execute.

### Milestone 6: Documentation updates

Goal: Document the new backend feature for future maintainers.

Work:

- Create `docs/expense-splitting.md` describing:
  - Purpose of groups and splits.
  - Data model summary and invariants.
  - API endpoints with example requests/responses.
  - Eligibility rules for splits.

- Update `docs/README.md` to include the new doc.

- Update `AGENTS.md` “Architecture & Documentation Signals” section to add `docs/expense-splitting.md` into the documentation map list.

Acceptance for Milestone 6:

- New doc exists and is referenced in `docs/README.md` and `AGENTS.md`.

## Concrete Steps

Run these commands from the repo root `/Users/thomasmachado/Github/worktrees/couples-v1` as you implement.

1) Inspect schema and generate Prisma client:

   - `npm run db:generate`

   Expected: Prisma client generation succeeds.

2) Create migration after editing schema:

   - `npx prisma migrate dev --name add-expense-splitting`

   Expected: a new folder appears in `prisma/migrations`.

3) Run tests after adding validation/helpers/tests:

   - `npm run test`

   Expected: tests pass and new test file runs.

4) Run lint/format when code changes are complete:

   - `npm run lint`
   - `npm run format`

## Validation and Acceptance

A human can validate end-to-end behavior with the following sequence:

1) Start the dev server:

   - `npm run dev`

2) Create a group (replace auth token via normal auth flow):

   - `POST /api/groups` with JSON `{ "name": "Casa", "icon": "home" }`

   Expected: 201 with group id.

3) Invite a member:

   - `POST /api/groups/{groupId}/members` with JSON `{ "email": "member@example.com" }`

   Expected: 201 with invitation token.

4) Accept invite:

   - `POST /api/group-invitations/accept` with JSON `{ "token": "..." }`

   Expected: membership created, status ACTIVE.

5) Create a split:

   - `POST /api/transaction-splits` with JSON including `unifiedTransactionId`, `groupId`, and participants with `shareBps` or `useDefaultWeights`.

   Expected: 201 with split and participants; shareBps sum to 10000; shareAmountCents sum equals the transaction amount in cents.

If any step fails, the API should return a clear JSON error and appropriate HTTP status.

## Idempotence and Recovery

- Creating groups and invitations is safe to retry; duplicates should be prevented by unique constraints and validation.
- Accepting an invitation should be idempotent: if the user is already a member, return success.
- Splits are unique per unified transaction; retrying the same split should return a 409 conflict.
- Soft deletes allow recovery by clearing `deletedAt` or `voidedAt` manually if needed.

## Artifacts and Notes

Keep evidence snippets in this section as you implement. Examples:

  Example migration list:

    prisma/migrations/20251219093000_add_expense_splitting/
      migration.sql

  Example validation error:

    { "success": false, "error": "Transação não elegível para divisão" }

## Interfaces and Dependencies

Use existing project patterns:

- Prisma client: `src/lib/prisma.ts` and models from `@prisma/client`.
- Auth: `auth()` from `@clerk/nextjs/server`, user lookup via `User.clerkId`.
- Validation: Zod schemas in `src/lib/validations/`.
- API routes: Next.js route handlers in `src/app/api/**/route.ts`.

Key interfaces and functions to define (names are prescriptive to ease consistency):

- `src/lib/transaction-splits.ts`:

  - `export function calculateShareBpsFromWeights(weights: number[]): number[]`
  - `export function calculateShareAmounts(totalCents: number, shareBps: number[]): number[]`
  - `export function assertEligibleUnifiedTransaction(tx: { creditDebitType: string; isInstallment: boolean; isBillPayment: boolean; isInvestment: boolean; }): void`

- Validation schemas in `src/lib/validations/transaction-splits.ts` (or similar):

  - `createGroupSchema`
  - `updateGroupSchema`
  - `inviteMemberSchema`
  - `acceptInviteSchema`
  - `createTransactionSplitSchema`

## Change Log

When this plan is updated during implementation, append a note here describing what changed and why.

2025-12-19: Plan location updated to `.agents/plans/couples-backend-v1.md` at user request; `.agents/execplans` copy is no longer the source of truth.
