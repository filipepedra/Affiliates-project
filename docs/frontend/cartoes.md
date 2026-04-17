# `/cartoes`

## Overview

The `/cartoes` page keeps its existing credit-card header and carousel data source, but the statement list below the carousel now reads from unified transactions. This makes the user page and the admin finances view render the same card statement contract for the selected card. The statement list hides future-dated rows based on the Brazil timezone, so installment rows only appear once their financial date is on or before today in `America/Sao_Paulo`. Installment badges use a strict fallback: show `N/TOTAL` only when the persisted unified data proves a reliable denominator; otherwise show `Parcela N`.

## Diagram

```mermaid
flowchart LR
  Carousel[Selected credit card in carousel] --> Hook[Statement hook]
  Hook --> UserApi[/api/unified-transactions view=transactions statementMode=1]
  Hook --> AdminApi[/api/admin/unified-transactions view=transactions statementMode=1]
  UserApi --> Unified[UnifiedTransactions query]
  AdminApi --> Unified
  Unified --> Serializer[SerializedTransaction]
  Serializer --> List[CreditCardStatementList]
```

## Data flow

- The carousel still uses the existing credit-card endpoints and card serializers.
- The statement list uses unified transactions with `view=transactions`, `statementMode=1`, `creditCardAccountId=<selected-card-id>`, `limit=20`, and cursor pagination.
- The admin finances view injects the same statement-list hook shape used by `/cartoes`, so both contexts render the same list behavior for the selected card.

## Statement behavior

- `statementMode=1` forces the unified query to read only `sourceType="credit_card"` rows for the selected `creditCardAccountId`.
- Statement rows are ordered by `transactionDate DESC, id DESC`.
- The list loads the first page eagerly, then fetches additional pages as the footer sentinel approaches the viewport.
- When auto-load does not trigger, the footer shows `Carregar mais` as a manual fallback.
- Switching the selected card resets pagination to page 1 and scrolls the statement section back to the top.
- The server excludes rows whose financial date is after the end of the current Brazil day.
- The list can include both debit and credit rows, which keeps posted refunds and reversals visible.

## Serialized transaction fields used by the page

- `dateTime` uses unified `transactionDate`, not the original purchase timestamp.
- `category` is exposed on the serialized transaction contract for downstream UI use, but `/cartoes` does not render category UI yet.
- `installment` is exposed as `{ current, total, label } | null`.

## Installment label rules

- If `chargeNumber` is absent, the serialized transaction has `installment = null`.
- If the backend finds at least 2 persisted unified rows for the same `userId + accountId + chargeIdentificator` group and the maximum `chargeNumber` is at least the current installment number, the label is `N/TOTAL`.
- If that evidence is missing, the label falls back to `Parcela N`.

## UI states

- Loading: render a skeleton block below the carousel.
- Empty: render `Nenhuma transação visível até hoje para este cartão.`
- Error: render `Não foi possível carregar o extrato deste cartão.`
- Loading more: keep already-rendered rows visible and show `Carregando mais transações...` in the footer.
