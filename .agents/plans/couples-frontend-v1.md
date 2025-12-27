# Implement couples-frontend-v1 (expense splitting for couples)

This plan is a living document. The sections "Progress", "Surprises & Discoveries", "Decision Log", and "Outcomes & Retrospective" must be kept up to date as work proceeds. The rules reference is .agents/PLANS.md and this plan must remain compliant with it.

## Purpose / Big Picture

After this work, a user can start the couples expense splitting flow from the home menu, see their groups, open a specific group, and mark eligible transactions from the last 30 days to split 50/50 with their partner. The user will see screens that closely match Figma, can add expenses through a drawer (a sliding panel) with multi-selection, and can undo splits. The result is verifiable by visiting http://localhost:3000/, opening the avatar menu to access "Dividir gastos", listing groups at /dividir-gastos, and viewing splits at /dividir-gastos/[groupId]/gastos with a working drawer and analytics events emitted.

## Progress

- [x] (2025-12-21 18:00Z) Initial plan created and saved at .agents/plans/couples-frontend-v1.md.
- [x] (2025-12-21 19:10Z) Update /api/unified-transactions backend to support 30-day and eligibility filters.
- [x] (2025-12-21 19:10Z) Create API wrappers and React Query hooks for groups, splits, and eligible transactions.
- [x] (2025-12-21 19:10Z) Implement /dividir-gastos and /dividir-gastos/[groupId]/gastos screens following Figma.
- [x] (2025-12-21 19:10Z) Add the "Dividir gastos" item to the avatar menu on home.
- [x] (2025-12-21 19:10Z) Integrate analytics (Segment + PostHog) with centralized event names.
- [x] (2025-12-21 19:35Z) Manually validate the end-to-end flow (via chrome-devtools MCP). Tests not run yet.

## Surprises & Discoveries

No surprises recorded yet.
 
- Observation: Attempting to split a transaction already split in another group returns 409 and surfaces the “Não foi possível dividir” toast; selection stays intact.
  Evidence: Network request POST /api/transaction-splits failed with 409 during MCP testing.

## Decision Log

- Decision: Use a rolling 30-day window for eligible transactions.
  Rationale: Matches the MVP request and avoids coupling to monthStartDay.
  Date/Author: 2025-12-21 / Codex.

- Decision: Require type=DEBITO when eligibleOnly=1; return 400 otherwise.
  Rationale: Keeps the endpoint contract explicit and avoids confusing implicit behavior.
  Date/Author: 2025-12-21 / Codex.

- Decision: MVP assumes exactly 2 active members per group (couple); do not handle larger groups.
  Rationale: Simplifies the 50/50 flow and avoids extra UI.
  Date/Author: 2025-12-21 / Codex.

- Decision: Multi-split stops at the first failure and shows a toast while keeping selection.
  Rationale: Avoids partial unexpected states and keeps the user in control.
  Date/Author: 2025-12-21 / Codex.

- Decision: Success drawer remains open in success state; user closes by clicking outside.
  Rationale: Matches the Figma behavior and avoids extra CTAs.
  Date/Author: 2025-12-21 / Codex.

- Decision: Map group icons to Lucide with Users fallback.
  Rationale: Keeps visual consistency with Figma without relying on arbitrary emojis.
  Date/Author: 2025-12-21 / Codex.

## Outcomes & Retrospective

No outcomes yet. This section will be filled after relevant milestones or at full completion.

## Context and Orientation

This repository is a Next.js (App Router) app with React 18, TypeScript, and Prisma. The standard data flow is Client Component -> React Query hook in src/hooks -> wrapper in src/lib/api.ts -> route handler in src/app/api -> serializer in src/lib/serializers. The expense splitting backend already exists and is documented in docs/expense-splitting.md. The relevant endpoints are /api/groups, /api/groups/{groupId}, and /api/transaction-splits.

"Unified transactions" are unified banking transactions stored in the database and served by src/app/api/unified-transactions/route.ts and the logic in src/lib/unified-transactions.ts. A "drawer" is the shadcn/ui sliding panel component (src/components/ui/drawer.tsx). Existing shadcn components live in src/components/ui and must be used without editing shared base components. The home avatar menu lives in src/components/user-nav.tsx.

The screens to implement are:
- /dividir-gastos (list of the user's groups with Figma empty state).
- /dividir-gastos/[groupId]/gastos (list of group splits and a drawer for selecting eligible transactions, with a success state).

Layouts must be as close to the Figma references as possible. The design references are the nodes provided by the user (home menu, group list, split list, drawer, success state). Use the shadcn MCP if you need component composition guidance.

## Figma

This section describes the screens with direct Figma references so the layout can be reproduced faithfully using shadcn components. Each URL points to the exact node in the prototype.

- Screen 1 (Home, avatar menu): add the "Dividir gastos" item to the menu. Reference: https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3045-128&m=dev

- Screen 2 (/dividir-gastos): list of user groups.
  Empty state: https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=2749-12466&m=dev
  Example with "casal" group listed: https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3045-521&m=dev

- Screen 3 (/dividir-gastos/[groupId]/gastos): list of shared expenses for the group.
  Empty state: https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3045-95&m=dev
  Example with expenses: https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3045-6&m=dev and https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3045-133&m=dev

Drawer for selecting expenses (Add expenses):
https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3045-230&m=dev
https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3045-325&m=dev
https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3045-422&m=dev

Success drawer (after splitting): https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3055-770&m=dev

## Diagram

The diagram below summarizes the feature flow. Use it only as a visual guide for the plan.

```
    flowchart LR
        A[Home: avatar menu] -->|"Dividir gastos"| B[/dividir-gastos]
        B --> C[/dividir-gastos/{groupId}/gastos]
        C --> D[Drawer: select transactions]
        D -->|GET| E[/api/unified-transactions view=transactions&type=DEBITO&days=30&eligibleOnly=1]
        C -->|GET| F[/api/transaction-splits?groupId=...]
        D -->|POST| G[/api/transaction-splits split: 50-50]
        C -->|DELETE| H[/api/transaction-splits/{splitId} (undo)]
        B -->|GET| I[/api/groups]
```

## Analytics

This section defines what will be instrumented and where the logic will live. All events must avoid PII and must not include names, emails, sensitive ids, or detailed transaction data. Use only counts and state flags. Event names and properties must be centralized in a constants file (for example, src/lib/analytics/expense-splitting-events.ts) to avoid ad-hoc strings.

### PostHog

PostHog is already configured via provider and must remain disabled in development/localhost. The instrumentation here is client-side, using the PostHog hook (posthog-js/react) inside the specific pages and components in this flow. Suggested events:

- PostHog Event: expense_splitting_drawer_opened
  Properties: { group_member_count: number, has_existing_splits: boolean }

- PostHog Event: expense_splitting_create_started
  Properties: { selected_count: number }

- PostHog Event: expense_splitting_create_success
  Properties: { selected_count: number }

- PostHog Event: expense_splitting_create_failed
  Properties: { selected_count: number, error_kind: "validation" | "conflict" | "unknown" }

- PostHog Event: expense_splitting_void_confirmed
  Properties: { had_confirmation: true }

### Sentry

Sentry is already configured for Next.js in this repo (sentry.*.config.ts). Do not add new global boundaries. For this flow, only capture unexpected errors during critical actions (loading eligible transactions, creating a split, undoing a split) using captureException with minimal context. The context must include only the action (for example, "create_split"), the HTTP status when available, and the selected count. Do not attach transaction ids, names, emails, or full payloads. Expected errors (such as validation 400s) should be shown to the user via toast without additional capture, unless they happen unexpectedly (status 500 or unclassified error).

## Plan of Work

First, update the /api/unified-transactions backend to accept two new query parameters in view=transactions mode: days (positive integer) and eligibleOnly (boolean). The days parameter applies a date filter (transactionDate >= today - days) and eligibleOnly applies eligibility filters (DEBITO, not installment, not bill payment, not investment). If eligibleOnly is present without type=DEBITO, return 400 with a clear error message. This change should be implemented in src/lib/unified-transactions.ts (parse and fetch) and src/app/api/unified-transactions/route.ts (pass-through). Update or add unit tests to ensure query validation.

Next, create wrappers in src/lib/api.ts and hooks in src/hooks to list groups, load group details, list splits by group, create a split, delete a split, and fetch eligible transactions for the drawer. These hooks should use React Query and follow the pattern of existing hooks, including cache invalidation after mutations.

Then, implement the UI in two new pages: src/app/dividir-gastos/page.tsx and src/app/dividir-gastos/[groupId]/gastos/page.tsx. Both should be Client Components because they use hooks. The /dividir-gastos page must render the Figma empty state when there are no groups. The /dividir-gastos/[groupId]/gastos page should show a header with group info, a list of splits, and an "Adicionar gastos" button that opens the drawer. The drawer must list eligible transactions from the last 30 days with checkbox multi-select and no "Select all". The "Dividir selecionados" button is disabled until there is a selection. When the user confirms, the app must create splits sequentially and stop on the first failure, showing an error toast and keeping selection. When all splits succeed, replace the drawer content with the Figma success state; the user can close by clicking outside. When undoing a split, open an AlertDialog confirmation and call DELETE /api/transaction-splits/{splitId} with cache invalidation.

Finally, add the "Dividir gastos" item to the avatar menu in src/components/user-nav.tsx pointing to /dividir-gastos. Integrate analytics (Segment and PostHog) with centralized event constants, ensuring no sensitive PII is sent. Manually validate the flow and run lint, typecheck, and relevant tests.

## Concrete Steps

Work in `<repo_root>/couples-v1`.

1) Update the /api/unified-transactions backend to support days and eligibleOnly.
   - Edit src/lib/unified-transactions.ts to:
     - Extend UnifiedTransactionsQueryParams and parseUnifiedTransactionsQuery to accept days (positive integer) and eligibleOnly (boolean).
     - Apply date and eligibility filters only when view=transactions.
     - Return 400 when eligibleOnly=1 without type=DEBITO.
   - Edit src/app/api/unified-transactions/route.ts to pass the new parameters through.
   - Add unit tests in src/lib/__tests__/unified-transactions-query.test.ts (or another appropriate file) covering:
     - eligibleOnly without type returns error.
     - invalid days returns error.
     - view=transactions with valid days/eligibleOnly applies filters.

2) Add API wrappers and hooks.
   - In src/lib/api.ts, add functions: getGroups, getGroup, getTransactionSplits, createTransactionSplit, deleteTransactionSplit, getEligibleUnifiedTransactions.
   - In src/hooks, add:
     - useGroups
     - useGroup
     - useTransactionSplits
     - useCreateTransactionSplit
     - useDeleteTransactionSplit
     - useEligibleUnifiedTransactions
   - Ensure cache invalidation via React Query after create/delete.

3) Map group icons.
   - Create src/lib/expense-splitting/group-icons.ts with a string -> Lucide icon map and Users fallback.
   - Proposed short map: home, heart, users, baby, pet, travel, food, shopping, car, plane.

4) Implement /dividir-gastos.
   - Create src/app/dividir-gastos/page.tsx.
   - Render group list and Figma empty state.
   - Each group links to /dividir-gastos/[groupId]/gastos.

5) Implement /dividir-gastos/[groupId]/gastos.
   - Create src/app/dividir-gastos/[groupId]/gastos/page.tsx.
   - Fetch group data to display name and members.
   - Fetch splits and render cards/rows per Figma, including an Undo action with AlertDialog.
   - Implement the "Adicionar gastos" drawer with eligible transactions (last 30 days), checkbox multi-select, and "Dividir selecionados".
   - On success, show the success drawer state per Figma, no CTA; close by clicking outside.

6) Integrate home menu.
   - Edit src/components/user-nav.tsx to add the "Dividir gastos" item.

7) Analytics.
   - Create a constants file (example: src/lib/analytics/expense-splitting-events.ts) with event names and properties.
   - Minimum events: open drawer, confirm split (success/failure), undo split.
   - Use trackEvent for Segment and usePostHog for PostHog; avoid PII.

8) Manual verification and tests.
   - Run typecheck and lint.
   - Start the app and validate the UI flow.

## Validation and Acceptance

Start the server and validate the end-to-end behavior.

- Run:

    npm run dev

- Visit http://localhost:3000/ and open the avatar menu. Expected: "Dividir gastos" appears and navigates to /dividir-gastos.
- In /dividir-gastos:
  - If there are no groups: the Figma empty state appears.
  - If there are groups: list with icon, name, and CTA to open the group.
- In /dividir-gastos/[groupId]/gastos:
  - The split list appears with an Undo action that asks for confirmation and removes the split after confirming.
  - The "Adicionar gastos" button opens the drawer with eligible transactions from the last 30 days.
  - Selecting multiple transactions and clicking "Dividir selecionados" creates 50/50 splits; on success, the drawer shows the Figma success state.
  - If the first failure occurs, the process stops, an error toast is shown, and selection is preserved.

Tests and quality:

- Run:

    npx tsc --noEmit

  Expected: no TypeScript errors.

- Run:

    npm run lint

  Expected: no lint errors.

- Run relevant unit tests (if added):

    npm run test

  Expected: all tests pass; the new query test should fail before the change and pass after.

## Idempotence and Recovery

Changes are additive and safe to reapply. If a step fails, reopen the specific file and reapply the edit. To revert locally, remove newly created files and revert edits in existing files with `git checkout -- <file>` only if requested by the user. Avoid any destructive commands.

## Artifacts and Notes

Expected manual validation call:

  GET /api/unified-transactions?view=transactions&type=DEBITO&days=30&eligibleOnly=1

Expected response shape:

  { success: true, data: { transactions: [ ... ], totalTransactions: N }, view: "transactions" }

## Interfaces and Dependencies

Backend:
- In src/lib/unified-transactions.ts, maintain and extend:
  - parseUnifiedTransactionsQuery(searchParams): must accept days (number) and eligibleOnly (boolean).
  - fetchUnifiedTransactions({ userId, creditDebitType, category, view, limit, days, eligibleOnly }): must apply filters when view=transactions.
- In src/app/api/unified-transactions/route.ts, pass days and eligibleOnly to fetchUnifiedTransactions and return 400 when validation fails.

Frontend:
- In src/lib/api.ts, expose functions:
  - getGroups(): Promise<Group[]>
  - getGroup(groupId: string): Promise<Group>
  - getTransactionSplits(groupId: string): Promise<TransactionSplit[]>
  - createTransactionSplit(payload: { unifiedTransactionId: string; groupId: string; participants: { userId: string; shareBps: number }[] }): Promise<TransactionSplit>
  - deleteTransactionSplit(splitId: string): Promise<void>
  - getEligibleUnifiedTransactions(days = 30): Promise<SerializedTransaction[]>

- In src/hooks, expose hooks that wrap React Query and cache invalidation.

UI:
- Use existing shadcn components in src/components/ui: Button, Card, Drawer, Checkbox, Separator, AlertDialog, Skeleton, Badge.
- Do not edit base components in src/components; create feature-specific components in new folders if needed.

Analytics:
- Centralize event names and properties in a dedicated file and reuse in the UI.
- Avoid sending emails, sensitive ids, or detailed transaction data. Use counts and flags.

Plan Change Note: Added the “Figma”, “Diagram”, and “Analytics” sections with user-requested details to improve visual fidelity, document the flow, and explicitly outline PostHog/Sentry instrumentation. 2025-12-21 / Codex
Plan Change Note: Translated the plan to English 2025-12-21 / Codex.
Plan Change Note: Updated progress checklist to reflect completed implementation steps. 2025-12-21 / Codex.
Plan Change Note: Recorded MCP manual validation completion and noted the 409 conflict behavior in Surprises. 2025-12-21 / Codex.
Plan Change Note: Updated route references from /grupos to /dividir-gastos after the app route change. 2025-12-27 / Codex.
