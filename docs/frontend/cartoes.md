# `/credit-cards`

## Overview

`/credit-cards` is the canonical authenticated user route for the shared compact credit-card selector. `/cartoes` remains only as a compatibility redirect to `/credit-cards`. The page uses the same selector that also powers the `Cartões` section inside `/admin/financas`. Instead of a carousel, it renders a multi-select list of credit-card rows where all visible cards start selected, clicking a card while all are selected isolates that card, clicking a selected card in a subset deselects it, and the last selected card stays selected. The summary total and the statement list both reflect only the selected subset.

Selector rows are ordered by `selectedBill.billTotalAmount DESC`, with cards that do not have a selected bill rendered last. Each row shows the card network label as the primary title and keeps the institution logo inside the same light-gray circular container used by the shared bank-account selector.

The statement list continues to use unified transactions, hides future-dated rows based on the Brazil timezone, and keeps the installment label fallback rules unchanged: show `N/TOTAL` only when persisted unified data proves a reliable denominator; otherwise show `Parcela N`.

## Diagram

```mermaid
flowchart LR
  Selector[Shared multi-select credit card list] --> UserHook[/credit-cards statement hook]
  Selector --> AdminHook[/admin/financas statement hook]
  UserHook --> UserApi[/api/unified-transactions view=transactions statementMode=1]
  AdminHook --> AdminApi[/api/admin/unified-transactions view=transactions statementMode=1]
  UserApi --> Unified[UnifiedTransactions query]
  AdminApi --> Unified
  Unified --> Serializer[SerializedTransaction]
  Serializer --> List[CreditCardStatementList]
```

## Data flow

- The selector still uses the existing credit-card endpoints and card serializers.
- The statement list uses unified transactions with `view=transactions`, `statementMode=1`, `creditCardAccountIds[]=<selected-card-id>`, `limit=20`, and cursor pagination. Single-card callers may still send `creditCardAccountId` only as a backward-compatible fallback.
- `/credit-cards` uses the public statement hook and `/api/unified-transactions`; `/admin/financas` keeps its own admin hook but targets the same shared statement-list component contract through `/api/admin/unified-transactions`.
- When multiple cards are selected, the top summary sums only the selected cards' `selectedBill.billTotalAmount`.

## Statement behavior

- `statementMode=1` forces the unified query to read only `sourceType="credit_card"` rows for the selected credit-card ids.
- Statement rows are ordered by `transactionDate DESC, id DESC`.
- The list loads the first page eagerly, then fetches additional pages as the footer sentinel approaches the viewport.
- When auto-load does not trigger, the footer shows `Carregar mais` as a manual fallback.
- If a later page fails after earlier rows are already visible, the list stays rendered and the footer shows an inline pagination error instead of replacing the whole statement.
- `totalTransactions` remains the full filtered total for the active statement selection on every page, not just the current page length.
- Switching the selected cards resets pagination to page 1 and scrolls the statement section back to the top.
- The server excludes rows whose financial date is after the end of the current Brazil day.
- The list can include both debit and credit rows, which keeps posted refunds and reversals visible.

## Serialized transaction fields used by the page

- `dateTime` uses unified `transactionDate`, not the original purchase timestamp.
- Because `/credit-cards` receives the financial date in `dateTime`, the row subtitle does not render `HH:mm`; it only shows safe metadata such as installment label and payment type.
- `category` is exposed on the serialized transaction contract for downstream UI use, but `/credit-cards` does not render category UI yet.
- `installment` is exposed as `{ current, total, label } | null`.

## Installment label rules

- If `chargeNumber` is absent, the serialized transaction has `installment = null`.
- If the backend finds at least 2 persisted unified rows with the same `accountId + chargeIdentificator` pair for the requesting user, and the maximum `chargeNumber` is at least the current installment number, the label is `N/TOTAL`.
- If that evidence is missing, the label falls back to `Parcela N`.

## UI states

- Loading: render a skeleton block below the selector.
- Empty: render `Nenhuma transação visível até hoje para o cartão selecionado.` or `... para os cartões selecionados.` depending on the active subset.
- Error: render `Não foi possível carregar o extrato do cartão selecionado.` or `... dos cartões selecionados.` only when the initial load has no visible rows.
- Loading more: keep already-rendered rows visible and show `Carregando mais transações...` in the footer.
- Pagination error after loaded rows: keep already-rendered rows visible and show `Não foi possível carregar mais transações ...` in the footer.
