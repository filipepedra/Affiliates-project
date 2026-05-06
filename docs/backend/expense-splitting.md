# Expense Splitting (Groups + Transaction Splits)

## Purpose

This document describes the expense splitting flow that lets users split a unified transaction across members of a group, without modifying the original banking data. It introduces the group model, invitations, transaction split records used by the API, and the current split-group frontend routes.

The shared `/financas` `FinancesView` now applies the same split-adjusted user-share semantics to both `Gastos` and `Receitas` (including `/admin/financas`). When split data loads successfully, income charts, category totals, split-only categories, and category drilldowns reflect the current user's share instead of raw unified-income totals; while split data is still loading or has failed, the `Receitas` chart/category section stays in its dedicated loading or error state instead of falling back to raw totals.

## Core Concepts

- **SplitGroup**: A named collection of users used to split expenses.
- **SplitGroup member**: A user in a group with a role (OWNER or MEMBER), a status (INVITED, ACTIVE, LEFT), and a default weight used for split defaults.
- **Invitation**: An email-based invitation that allows a user to join a group via a token.
- **Transaction split**: A record that references a unified transaction and stores a per-user percentage share (basis points) and per-user amount snapshot (cents).
- **Manual split item**: A split item created from an embedded manual transaction payload. The backend creates the manual source row, its unified projection, and the split in one transaction.
- **Split balance checkpoint**: A group-level marker that closes one balance window and starts the next one. Current balances use the active window (items/settlements created after the latest checkpoint), while drawer candidate lists keep a capped timeline that can include historical entries.
- **Split settlement**: A persisted payment confirmation linked to one real outbound unified transaction used to settle balances between two members.

## Data Model Summary

- `SplitGroup`
  - `name`, `icon`, `createdByUserId`, `deletedAt`
- `SplitGroupMember`
  - `role`, `status`, `defaultWeight`, `joinedAt`, `leftAt`
- `SplitGroupInvitation`
  - `email`, `token`, `status`, `expiresAt`
- `TransactionSplit`
  - `unifiedTransactionId` (unique), `groupId`, `createdByUserId`, `voidedAt`
- `TransactionSplitParticipant`
  - `userId`, `shareBps` (0–10000), `shareAmountCents`
- `SplitBalanceCheckpoint`
  - `groupId`, `createdAt`
- `SplitSettlement`
  - `groupId`, `unifiedTransactionId` (unique), `createdByUserId`, `payerUserId`, `recipientUserId`, `amountCents`
  - `UnifiedTransactions` exposes the `splitSettlement` relation; settlement state is persisted in `SplitSettlement` (not as a primary boolean workflow flag in `UnifiedTransactions`)

## Invariants

- A split belongs to exactly one unified transaction (1:1 via `unifiedTransactionId`).
- A split has at least one persisted participant after zero-share normalization.
- A `DEBITO` split may persist exactly one participant only when that participant is not the payer.
- A `CREDITO` split still requires more than one persisted participant.
- The sum of `shareBps` is always 10000.
- Persisted participants always have `shareBps > 0` (zero-share payload entries are normalized out before persistence).
- Participants must be ACTIVE members of the group.
- Splits are soft-deleted via `voidedAt`.
- Groups are soft-deleted via `deletedAt`.
- A checkpoint is automatically created when the active window's global transfer plan becomes empty.

## Eligibility Rules

A unified transaction is eligible to be split only when:

- `creditDebitType` is `DEBITO` or `CREDITO`.
- `isBillPayment` is `false`.
- `isInvestment` is `false`.

Additional group-aware rules:

- **Settlement eligibility** (`/api/split-settlements?view=eligible`)
  - current-user outbound only
  - excludes `sourceType = credit_card`
  - candidate window: last 90 days (capped, regardless of checkpoint existence)
  - still capped at 500 most recent `DEBITO` transactions
  - excludes transactions already registered in `SplitSettlement`
  - excludes transactions linked to non-voided split items (`TransactionSplit.voidedAt = null`); voided split items can become eligible again
- **Add-item DEBITO eligibility** (`+ Adicionar item`)
  - candidate window: last 90 days (capped, regardless of checkpoint existence)
  - includes installment transactions (`includeInstallments=1` in this flow; when omitted, backend applies `isInstallment = false`)
  - does **not** exclude internal transfers by default (configurable via `excludeInternalGroupTransfers`; disabled for this flow)
- **Add-item CREDITO eligibility** (`+ Adicionar item`)
  - uses the same group-aware candidate window as DEBITO
  - candidate window: last 90 days (capped, regardless of checkpoint existence)
  - includes installment transactions (`includeInstallments=1` in this flow; when omitted, backend applies `isInstallment = false`)

## Balance Direction

- For `DEBITO` splits, participants owe their share to the payer.
- For `CREDITO` splits, direction is inverted: the payer redistributes a gain, so participants are owed their share by the payer.
- Net balances aggregate both transaction types before final debt netting between member pairs.
- Settlements are applied after split netting.
- Overpayment is allowed: balances can cross zero, flip transfer direction, and still be reduced to the canonical global plan.

## API Endpoints (Backend Only)

### Groups

- `POST /api/split-groups`
  - Body: `{ "name": "Casa", "icon": "home" }`
  - Supported group icon keys: `users`, `home`, `family`, `company`, `work`, `pet`, `travel`, `food`, `shopping`, `car`, `plane`, `football`, `gym`, `party`, `games`, `study`.
  - Creates a group and an OWNER member for the creator.

- `GET /api/split-groups`
  - Lists groups where the current user is an ACTIVE member.

- `GET /api/split-groups/{groupId}`
  - Fetches group details and members.

- `PATCH /api/split-groups/{groupId}`
  - Updates group name/icon (OWNER only).

- `DELETE /api/split-groups/{groupId}`
  - Soft deletes a group (OWNER only).

### Members + Invitations

- `GET /api/split-groups/{groupId}/members`
  - Lists active members and pending invitations.

- `POST /api/split-groups/{groupId}/members`
  - Body: `{ "email": "member@example.com" }`
  - Creates a group invitation (OWNER only).

- `DELETE /api/split-groups/{groupId}/members`
  - Body: `{ "userId": "...", "nextOwnerUserId"?: "..." }`
  - Removes a member (OWNER) or allows self-leave.
  - If an OWNER leaves and there are other ACTIVE members, `nextOwnerUserId` is required to transfer ownership in the same operation.
  - If an OWNER leaves and no ACTIVE member remains, self-leave is allowed without transfer.

- `GET /api/split-group-invitations`
  - Lists pending invitations for the current user’s email.

- `POST /api/split-group-invitations/accept`
  - Body: `{ "token": "..." }`
  - Accepts an invitation and activates membership.

### Transaction Splits

- `POST /api/transaction-splits`
  - Body, existing unified transaction with explicit shares:
    - `{ "source": "existing", "unifiedTransactionId": "...", "groupId": "...", "participants": [{ "userId": "...", "shareBps": 5000 }, ...] }`
  - Body, existing unified transaction with default weights:
    - `{ "source": "existing", "unifiedTransactionId": "...", "groupId": "...", "useDefaultWeights": true, "participants": [{ "userId": "..." }, ...] }`
  - Legacy existing-transaction callers may omit `source`; root `unifiedTransactionId` keeps the same behavior as `source: "existing"`.
  - Body, embedded manual transaction:
    - `{ "source": "manual", "groupId": "...", "manualTransaction": { "type": "expense", "amount": 42.5, "dateTime": "2025-12-09T03:00:00.000Z", "description": "Mercado", "category": "Compras" }, "participants": [{ "userId": "...", "shareBps": 5000 }, ...] }`
  - Manual payload validation reuses the standalone manual transaction rules: `expense`/`income`, positive amount with two decimal places, non-future date, required 255-character description, and type-compatible category.
  - For `source: "manual"`, the server creates `ManualTransaction`, its `UnifiedTransactions` projection, checkpoint rollback when needed, `TransactionSplit`, split participants, and checkpoint recompute inside one Prisma transaction. If any step fails, no manual row, unified projection, split, or checkpoint mutation remains.
  - Split creation runs inside the same group-scoped advisory lock used by settlements: `pg_advisory_xact_lock(hashtext(groupId))`.
  - Split creation Prisma transaction options: `maxWait: 5000`, `timeout: 15000`.
  - Explicit-share payloads are normalized server-side to include only `shareBps > 0` participants; after normalization, at least 1 participant is required.
  - The same normalization and minimum-participant checks apply to `useDefaultWeights` payloads.
  - `DEBITO` splits may persist exactly one positive participant when that participant is not the payer.
  - `CREDITO` splits still require more than one positive participant after normalization.

  - Automatic checkpoint behavior:
    - If the selected existing transaction or embedded manual transaction is historical (at or before latest checkpoint), backend first deletes every `SplitBalanceCheckpoint` newer than that transaction timestamp.
    - After creating a split, backend recomputes the active balance window.
    - If the active window has at least one non-voided split and all debts net to zero, a new `SplitBalanceCheckpoint` is created.

- `GET /api/transaction-splits?groupId=...`
  - Lists splits for groups the user belongs to.
  - Default view (`active`) returns only splits from the active window (created after the latest checkpoint).
  - Supports `view=history` for pre-checkpoint splits (created at or before latest checkpoint), used by the inline "Mostrar todos os itens" reveal.
  - Supports `view=checkpoint` to return:
    - `latestCheckpointAt`
    - `historicalSplitCount`
  - Supports `view=summary` for the monthly chart payload used by `/split-group/[groupId]/monthly-chart`.
  - Supports `view=balances` for the canonical global transfer-plan payload used by `/split-group/[groupId]/items`.
  - `view=summary` returns:
    - `monthlyTotals` (saldo mensal)
    - `monthlyExpenseTotals` (gastos mensais)
    - `monthlyIncomeTotals` (receitas mensais)
    - `userShareMonthlyTotals` (saldo mensal da cota do usuário)
    - `userShareMonthlyExpenseTotals` (gastos mensais da cota do usuário)
    - `userShareMonthlyIncomeTotals` (receitas mensais da cota do usuário)
  - Summary reads are bounded to the chart horizon window (6 custom month periods based on `monthStartDay`) and also respect the stricter `days` filter when provided.
  - `view=balances` returns:
    - `transfers[]`
    - `currentUserPayableTransfers[]`
    - `currentUserBalanceView`
  - Each transfer includes:
    - `payerUserId`, `payerName`, `payerImageUrl`
    - `recipientUserId`, `recipientName`, `recipientImageUrl`
    - `amountCents`
  - Balances are computed over non-voided splits and settlements in the active window only (post-checkpoint).
  - Computation stages:
    - First compute member net positions for the active window.
    - Then build one stable greedy compensation plan by sorting debtors and creditors by amount descending, then `userId` ascending.
  - Netting semantics:
    - `DEBITO`: participants owe their share to the payer.
    - `CREDITO`: direction is inverted; participants are owed by the payer.
    - Settlements reduce payer-to-recipient debt and may flip direction if they exceed the current debt.
  - Ordering contract:
    - `transfers[]` is emitted in the greedy execution order.
    - `currentUserPayableTransfers[]` is the subset where the authenticated user is the payer.
    - `currentUserBalanceView` is derived from the same global `transfers[]` plan and exists only to support user-centric rendering.
    - `currentUserBalanceView.youOwe[]` filters transfers where `payerUserId === currentUserId`.
    - `currentUserBalanceView.owedToYou[]` filters transfers where `recipientUserId === currentUserId`.
    - `currentUserBalanceView.isSettledForCurrentUser` can be `true` even when `transfers[]` is non-empty, as long as all remaining transfers are between other members.
  - Usage split:
    - `/split-group/[groupId]/items` calls `view=balances`.
    - `/split-group/[groupId]/monthly-chart` keeps using `view=summary`.
    - `/split-group/[groupId]/items` calls `view=checkpoint` and `view=history` for checkpoint divider + historical reveal.
    - Settlement CTAs, Pix generation, member selection, and payment registration must keep using `currentUserPayableTransfers[]`, not `currentUserBalanceView`.
    - `view=ids` intentionally remains unscoped by checkpoint to keep split eligibility blocking stable even for older items.
    - Pagination uses `limit` plus an opaque `cursor` derived from `unifiedTransaction.transactionDateTime` and `TransactionSplit.id`, ordered by `unifiedTransaction.transactionDateTime desc, id desc`.
    - `pagination.nextCursor` remains a string or `null`, but it is now opaque and must be treated as an implementation detail by clients.
    - Malformed or legacy cursors return `400` with `Cursor inválido`; clients must treat `pagination.nextCursor` as opaque and must not construct cursor values from item IDs.
    - The same cursor contract applies to `view=active`, `view=history`, and `view=ids`.

- `GET /api/transaction-splits/{splitId}`
  - Fetches split details.

- `DELETE /api/transaction-splits/{splitId}`
  - Voids a split (creator or OWNER only).
  - If the split transaction is historical (at or before latest checkpoint), backend deletes checkpoints newer than the split transaction timestamp before recomputing balances.
  - Automatic checkpoint behavior:
    - After voiding, backend recomputes the active balance window.
    - If the window still has at least one split and all debts net to zero, a new `SplitBalanceCheckpoint` is created.

### Settlements

- `POST /api/split-groups/{groupId}/settlements/pix-code`
  - Backend-only static Pix copy-paste generation for split-group settlements.
  - Body:
    - `{ "recipientMemberId": "...", "keyType": "cpf" | "email", "amountCents": 12345 }`
  - Success (200):
    - `{ "copyPasteCode": "...", "txid": "...", "recipientMemberId": "...", "keyType": "cpf" | "email", "amountCents": 12345 }`
  - Error envelope:
    - `{ "success": false, "error": { "code": "...", "message": "..." } }`
  - Error codes:
    - `INVALID_REQUEST` (400)
    - `UNAUTHORIZED` (401)
    - `FORBIDDEN_GROUP_ACCESS` (403)
    - `GROUP_OR_MEMBER_NOT_FOUND` (404)
    - `PIX_KEY_UNAVAILABLE_OR_INVALID` (422)
    - `PIX_CODE_GENERATION_FAILED` (500)
  - Notes:
    - Requester must be an ACTIVE member of the group.
    - `recipientMemberId` must be an ACTIVE member in the same group.
    - `amountCents` must be positive and capped at `10_000_000` (`R$ 100.000,00`).
    - `copyPasteCode` is generated on demand and is not persisted.

### Split Settlements

- `GET /api/split-settlements?groupId=...&view=active`
  - Returns persisted settlements from the active checkpoint window for the group (settlements created after the latest checkpoint; if no checkpoint exists, the active list is the whole current group timeline):
    - settlement id
    - payer/recipient ids and names
    - transaction name
    - amount + `amountCents`
    - transaction datetime
    - createdAt

- `GET /api/split-settlements?groupId=...&view=history&historyEndAt=...&historyStartAfter=...`
  - Returns persisted settlements for one historical checkpoint range.
  - Used by `/split-group/[groupId]/items` so the inline "Mostrar todos os itens" history reveal can render a mixed timeline of:
    - historical split items
    - historical settlements
  - `historyEndAt` is the checkpoint upper bound (inclusive).
  - `historyStartAfter` is the previous checkpoint lower bound (exclusive); omitted for the oldest historical window.

- `GET /api/split-settlements?groupId=...&view=eligible`
  - Returns current-user eligible outbound transactions for manual settlement registration.
  - Current eligibility filters:
    - `creditDebitType = DEBITO`
    - `sourceType != credit_card`
    - `isBillPayment = false`
    - `isInvestment = false`
  - Candidate window: last 90 days (capped, regardless of checkpoint existence).
  - Still capped at 500 most recent eligible transactions.
  - Excludes already-registered settlements and transactions already used by non-voided split items.
  - Does not derive or pre-filter recipient by CPF/PIX metadata in this endpoint.

- `POST /api/split-settlements`
  - Body: `{ "groupId": "...", "unifiedTransactionId": "...", "recipientUserId": "..." }`
  - Client supplies `recipientUserId`; server validates membership/eligibility and persists `SplitSettlement`.
  - Response now includes privacy-safe identity helpers:
    - `direction`: `OUTGOING | INCOMING | UNKNOWN` from the authenticated user's perspective.
    - `counterpartyName`: the other party display name from the same perspective.
  - `payerUserId` / `recipientUserId` are no longer returned by this endpoint.
  - Creation runs inside a group-scoped advisory-lock transaction (`pg_advisory_xact_lock(hashtext(groupId))`) so eligibility reads, duplicate checks, rollback, outstanding-balance checks, settlement insert, and checkpoint recompute all happen in one serialized critical section.
  - Settlement creation Prisma transaction option: `timeout: 15000`.
  - If the selected transaction is historical (at or before latest checkpoint), backend deletes every `SplitBalanceCheckpoint` newer than that transaction timestamp before recalculating active-window balances.
  - Rejects transactions already linked to a non-voided `TransactionSplit` to avoid double-counting the same bank movement.
  - Installment transactions are accepted for both eligibility and creation.
  - The recipient must still appear in the authenticated user's `currentUserPayableTransfers[]` subset for the active checkpoint window at registration time.
  - When the debit transaction amount exceeds the current-window debt, the full transaction amount is persisted and the excess flips the active-window balance direction instead of being discarded.
  - This behavior applies only to new settlements created after the rule change; previously persisted settlements remain as recorded.
  - Uniqueness is enforced on `SplitSettlement.unifiedTransactionId`, so one financial transaction can back at most one settlement.
  - If a provided `unifiedTransactionId` does not belong to the authenticated user, API returns `404` (`TRANSACTION_NOT_FOUND`) to avoid resource enumeration.
  - After a successful settlement create, the server re-evaluates whether the active window is fully settled and creates a split-balance checkpoint when appropriate.
  - Error contract (stable):
    - `403` + `FORBIDDEN`: requester is not an active member of the group.
    - `404` + `TRANSACTION_NOT_FOUND`: transaction does not exist for the authenticated user (includes "belongs to another user" to prevent resource enumeration).
    - `409` + `SETTLEMENT_EXISTS`: transaction already registered as settlement.
    - `409` + `INVALID_SETTLEMENT`: transaction already used by a non-voided split item.
    - `400` + `INVALID_SETTLEMENT`: transaction is not eligible (for example non-outbound transaction or invalid recipient).
    - `422` + `INVALID_SETTLEMENT`: there is no outstanding debt for the chosen recipient in the active window.
    - `429` + `RATE_LIMIT`: settlement create rate limit exceeded for the requester/group window.

- `DELETE /api/split-settlements/{settlementId}`
  - Removes a settlement (creator or OWNER only).
  - If the settlement transaction is historical (at or before latest checkpoint), backend rolls back checkpoints newer than the settlement transaction timestamp before deleting and recomputing active-window checkpoint state.
  - After delete, backend recomputes active-window checkpoint state.
  - Error contract:
    - `404` + `SETTLEMENT_NOT_FOUND`: settlement not found or not visible for the current member.
    - `403` + `FORBIDDEN`: requester is not allowed to remove this settlement.

### Group Feed Timeline

- `/split-group/[groupId]/items` uses one checkpoint-based timeline model for both split items and settlements.
- The balance card on `/split-group/[groupId]/items` renders a user-centric projection from `currentUserBalanceView` (`Você está devendo`, `Está devendo você`, or `Vocês estão quites`) while `Acertar contas` still depends only on `currentUserPayableTransfers[]`.
- The active feed mixes:
  - current-window split items
  - current-window settlements
- Historical checkpoint reveals ("Mostrar todos os itens") mix:
  - split items inside that checkpoint range
  - settlements inside that checkpoint range
- This prevents users from creating a new item or registering a payment from an actionable candidate list and then seeing the result hidden immediately behind checkpoint history.
- Drawer behavior (`+ Adicionar item` and `Acertar contas -> Registrar pagamento`):
  - Lists first show current-window candidates and a checkpoint divider.
  - Historical candidates can be revealed inline through `Mostrar todos os itens`.
  - Selecting a historical candidate triggers an in-drawer confirmation state (`Voltar`/`Continuar`) explaining rollback + balance recalculation before persist.

### Split Dataset Scoping

- `/api/user-splits` and `/api/admin/user-splits` may return a mixed list containing both `DEBITO` and `CREDITO` splits.
- Consumers that aggregate split values must scope by dataset before applying split math:
  - expense datasets aggregate only `DEBITO`
  - income datasets aggregate only `CREDITO`
- The app now uses a single combined split behavior (legacy `mine`/`shared` modes were removed). Expense-side split adjustments (monthly totals, category totals, and category monthly totals) must ignore `CREDITO` splits.

### /financas Expense Exclusion

- Registered settlements are excluded only from expense-side unified-transactions reads.
- Applied in:
  - expense summary (`type=DEBITO`)
  - expense category drilldown (`type=DEBITO&category=...`)
- Not changed in this issue:
  - income queries
  - contas
  - `RecentTransactionsList`
  - raw account transaction APIs
  - raw credit-card transaction APIs

## Notes

- The split UI is available at `/split-group` and `/split-group/[groupId]/items`.
- Percentage shares are stored as basis points to avoid floating-point drift.
- For default-weight splits, participant ordering is stabilized by `userId` ascending before deriving default shares.
- `shareBps` uses deterministic largest-remainder distribution, breaking equal remainders by stable participant order.
- Amount snapshots (`shareAmountCents`) are calculated at split creation time from exact fractions and distribute only the real leftover cents.
- For better read performance on summary/list flows, `TransactionSplit` includes a composite index on (`groupId`, `voidedAt`) in addition to single-column indexes.
