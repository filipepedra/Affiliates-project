# Move split balance calculation to the API and return balances with splits

This plan is a living document. The sections `Progress`, `Surprises & Discoveries`, `Decision Log`, and `Outcomes & Retrospective` must be kept up to date as work proceeds.

Follow the repository's plan rules in `.agents/PLANS.md`. This document must be maintained in accordance with that file.

## Purpose / Big Picture

After this change, the group expenses page will receive pre-calculated split balances directly from the API, so the client no longer needs to compute "you owe" / "owed to you." This makes the business logic consistent across clients and reduces UI logic. You can see it working by loading a group's "Gastos" page and confirming the balance section matches the API response from `GET /api/transaction-splits?groupId=<id>`.

## Progress

- [ ] (2026-01-30 00:00Z) Add API-side split balances to `GET /api/transaction-splits` response.
- [ ] (2026-01-30 00:00Z) Update API client (`src/lib/api.ts`) and hook (`src/hooks/use-transaction-splits.ts`) to return balances.
- [ ] (2026-01-30 00:00Z) Update group expenses UI to render server-provided balances and remove client-side calculation.
- [ ] (2026-01-30 00:00Z) Update tests for the new response shape and balance rendering.

## Surprises & Discoveries

- Observation: The current balance calculation used the total transaction amount per participant, not each participant's share.
  Evidence: `src/lib/expense-splitting/split-balances.ts` previously added/subtracted the total transaction amount for each counterparty.
  Update: The shared balance rule now uses each participant's `shareAmountCents` instead.

## Decision Log

- Decision: Update the balance rule to use each participant's `shareAmountCents` and move it to the API.
  Rationale: Supports proportional and non-proportional splits with correct per-participant balances.
  Date/Author: 2026-01-31 / Codex

- Decision: Add `balances` as a top-level field in the `GET /api/transaction-splits` response while keeping `data` as the split array.
  Rationale: Minimizes breakage for existing clients while enabling new clients to consume balances.
  Date/Author: 2026-01-30 / Codex

## Outcomes & Retrospective

To be completed after implementation.

## Context and Orientation

Balances are currently computed in the client using `buildSplitBalances` from `src/lib/expense-splitting/split-balances.ts` and rendered in `src/app/dividir-gastos/[groupId]/gastos/page.tsx`. The splits themselves are fetched by `GET /api/transaction-splits` in `src/app/api/transaction-splits/route.ts`, and the hook `src/hooks/use-transaction-splits.ts` exposes the splits to the page. The API client wrapper is in `src/lib/api.ts`.

Key terms:

- "Split" means a transaction divided among group participants.
- "Balance" means the net amount one member owes the current user or is owed by the current user.
- "Current user" is the authenticated user from `requireUser()`.

## Plan of Work

### Code

1. Add server-side balance computation to `GET /api/transaction-splits`.
   - File: `src/app/api/transaction-splits/route.ts`
   - After `splits` are fetched and `data` is determined, compute balances only when `groupId` is provided.
   - Fetch active group members for the same group so names/emails/avatar are stable:
     - Use `prisma.groupMember.findMany` with `groupId`, `status: "ACTIVE"`, include `user` fields (`id`, `name`, `email`, `imageUrl`).
   - Build `membersById` as `Record<string, GroupMemberUser>`.
   - Call `buildSplitBalances({ splits: data, currentUserId: user.id, membersById })`.
   - Return response shape:
     - `success: true`
     - `data: data` (array of `TransactionSplit`)
     - `balances: SplitBalances | null` (only when groupId is present; otherwise null)
     - `pagination: { nextCursor, hasMore, limit }`
   - Ensure this uses the updated rule (per-participant `shareAmountCents`), which is encoded in `buildSplitBalances`.

2. Update API types and client wrapper to expose balances.
   - File: `src/lib/api.ts`
   - Introduce a new type:
     - `type TransactionSplitsPayload = { splits: TransactionSplit[]; balances: SplitBalances | null; pagination: { nextCursor: string | null; hasMore: boolean; limit: number } }`
     - Alternatively, keep pagination outside the payload and mirror the server response shape; document the chosen shape clearly.
   - Update `TransactionSplitsResponse` to include `balances?: SplitBalances | null`.
   - Update `getTransactionSplits` to return `{ splits, balances }`, by reading `response.data.data` (splits array) and `response.data.balances`.

3. Update the transaction splits hook to surface balances.
   - File: `src/hooks/use-transaction-splits.ts`
   - Update `queryFn` and return signature:
     - `return { splits: query.data?.splits ?? [], balances: query.data?.balances ?? null, isLoading, error, refetch }`
   - Make sure all callers are updated to the new shape.

4. Update the group expenses page to use server-provided balances.
   - File: `src/app/dividir-gastos/[groupId]/gastos/page.tsx`
   - Remove the client-side `buildSplitBalances` import and `useMemo` that creates `splitBalances`.
   - Use `balances` from `useTransactionSplits`.
   - Ensure the UI expects `balances` possibly null; use `balances?.youOwe` / `balances?.owedToYou` with fallbacks.
   - Preserve existing UI behavior, loading states, and Portuguese error text.

5. Keep `buildSplitBalances` as a shared library function.
   - File: `src/lib/expense-splitting/split-balances.ts`
   - It remains the canonical logic used by the API and uses per-participant `shareAmountCents`.

6. Update expense splitting documentation to reflect server-side balances.
   - File: `docs/expense-splitting.md`
   - Document that balances are now computed in the API response for transaction splits.
   - Note the response field (`balances`) and that clients should not recompute balances.

### Product Analytics (optional)

No changes required; balance display should continue to be a view-only rendering.

### Logs

- Sentry: No new Sentry events needed.
- Logs: Optional debug log if balances computation is skipped due to missing `groupId`, but avoid noise. Prefer no new logs unless troubleshooting indicates it.

## Diagram

Mermaid diagram (to be included exactly in the plan file):

    flowchart LR
      A[Client: Group Expenses page] --> B[Hook: useTransactionSplits]
      B --> C[API: GET /api/transaction-splits?groupId]
      C --> D[Server: compute balances via buildSplitBalances]
      D --> E[Response: { data: splits, balances, pagination }]
      E --> A
      A --> F[UI renders owedToYou / youOwe lists]

## Figma (optional)

No Figma references.

## Concrete Steps

1. Edit `src/app/api/transaction-splits/route.ts` to add `balances` to the response for group requests.
2. Edit `src/lib/api.ts` to parse `balances` and return `{ splits, balances }`.
3. Edit `src/hooks/use-transaction-splits.ts` to surface `balances`.
4. Edit `src/app/dividir-gastos/[groupId]/gastos/page.tsx` to use `balances` instead of computing locally.
5. Update `docs/expense-splitting.md` to describe API-provided balances.
6. Update tests as described below.

Commands (from repo root):

- `npx tsc --noEmit`
- `npm run test`

Expected check (example):

- `GET /api/transaction-splits?groupId=<id>` returns JSON with `balances` present and non-null.

## Tests

Add or update:

- `src/app/api/transaction-splits/route.test.ts`:
  - Add a test to assert `balances` is included when `groupId` is provided.
  - Construct splits with known shares; assert `balances.owedToYou`/`youOwe` matches the per-participant `shareAmountCents` rule.
- `src/app/dividir-gastos/[groupId]/gastos/page.test.tsx`:
  - Update mocks for `useTransactionSplits` to include `balances`.
  - Assert the UI renders balance rows from server-provided `balances`.

## Validation and Acceptance

- Run the app (`npm run dev`) and open a group expenses page.
- Verify:
  - The "Esta devendo voce" section appears with correct values.
  - The browser network response for `/api/transaction-splits?groupId=<id>` includes `balances`.
- Run `npm run test`; expect all tests to pass.
- If balance values match the current production behavior (same numbers as before), the change is accepted.
- If balance values match the per-participant share amounts for proportional and non-proportional splits, the change is accepted.

## Idempotence and Recovery

- All edits are additive and can be rerun safely.
- If needed, rollback by removing the `balances` field and restoring the old hook/page usage of `buildSplitBalances`.

## Artifacts and Notes

Include a short snippet of the API response in the plan file after implementation, for example:

    {
      "success": true,
      "data": [ ... ],
      "balances": {
        "youOweTotalCents": 0,
        "owedToYouTotalCents": 101515,
        "youOwe": [],
        "owedToYou": [ ... ]
      },
      "pagination": { "nextCursor": null, "hasMore": false, "limit": 20 }
    }

## Interfaces and Dependencies

- `src/app/api/transaction-splits/route.ts` should return:
  - `balances: SplitBalances | null` on GET
- `src/lib/api.ts` should expose:
  - `getTransactionSplits(groupId: string): Promise<{ splits: TransactionSplit[]; balances: SplitBalances | null }>`
- `src/hooks/use-transaction-splits.ts` should expose:
  - `balances: SplitBalances | null` in its return object
- `src/app/dividir-gastos/[groupId]/gastos/page.tsx` should render balances using:
  - `balances?.youOwe` and `balances?.owedToYou`
