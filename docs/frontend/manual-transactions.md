# Manual Transactions on `/analysis`

## Overview

This document describes the frontend creation flows for manual transactions. On `/analysis`, the reusable drawer creates manual expense and income entries through `POST /api/manual-transactions`, refreshes unified finance queries, and exposes manual metadata in category drilldown rows. The split add-item drawer at `/split-group/[groupId]/items` reuses the same manual field rules but persists only on final split confirmation through `POST /api/transaction-splits` with `source: "manual"`. Account transactions now live on `/accounts`, while credit-card statements live on `/credit-cards`.

## Diagram

```mermaid
flowchart TD
  Header["/analysis header CTA"] --> Drawer["Manual transaction drawer"]
  Drawer --> Form["Tipo, Valor, Data, Descrição, Categoria"]
  Form --> Validate["Client validation in Portuguese"]
  Validate -->|valid| API["POST /api/manual-transactions"]
  Validate -->|invalid| Inline["Inline field errors, keep typed values"]
  API -->|success| Invalidate["Invalidate unified transaction queries"]
  API -->|success| Refresh["Refresh charts, totals, and category drilldown"]
  API -->|error| Inline
  Refresh --> Badge["Manual badge on manual drilldown rows"]
  Refresh --> Raw["Contas feed refreshes via paginated unified account transactions"]
  SplitHeader["Split + Adicionar item"] --> SplitManual["Manual mode"]
  SplitManual --> SplitValidate["Same field validation"]
  SplitValidate --> SplitHistory{"Data <= latest checkpoint?"}
  SplitHistory -->|yes| SplitConfirmHistory["Desfazer acerto de contas"]
  SplitHistory -->|no| SplitStep["Defina como dividir"]
  SplitConfirmHistory --> SplitStep
  SplitStep --> SplitAPI["POST /api/transaction-splits source=manual"]
```

## Entry Points

- The CTA label is `Adicionar transação`.
- On `/analysis`, the CTA is the header action button and stays visible regardless of whether the user is on `Gastos`, `Receitas`, or `Resultado`.
- The inline CTA inside `FinancesView` is intentionally disabled for the `/analysis` variant to avoid rendering a second manual-transaction trigger inside the content area.
- The split group item page also exposes manual entry inside the existing `+ Adicionar item` drawer through the round header icon button. This does not change `/analysis`.

## Drawer Fields

The drawer creates new records with these fields only:

- `Tipo`
- `Valor`
- `Data`
- `Descrição`
- `Categoria`

Fields intentionally excluded from this iteration:

- `Observação`
- `Meio`
- `Origem`
- `Fonte`
- `Transferência`

## Field Rules

### Tipo

- Required.
- Rendered as a `Despesa` / `Receita` toggle (same interaction pattern used in split drawers).
- Resets to `Despesa` every time the drawer is opened.
- Stays visible for the whole flow.

### Valor

- Required.
- Must be greater than zero.
- Accepts up to 2 decimal places.

### Data

- Required.
- Cannot be in the future.
- The UI collects only the calendar date and converts it into an ISO datetime at the local start of that day before calling the API.

### Descrição

- Required.
- Trimmed before submit.
- Uses the backend length limit (`255` characters).

### Categoria

- Required.
- Enabled according to the selected type in the toggle.
- Options come from the shared category constants:
  - `EXPENSE_CATEGORIES` for `expense`
  - `INCOME_CATEGORIES` for `income`
- When the user changes `Tipo`, the current category is cleared immediately if it is not valid for the new type.

## Submit Behavior

### Success

On a successful `POST /api/manual-transactions` response, the frontend:

- keeps the drawer open and transitions to an inline success step
- shows the `Transação adicionada` confirmation screen inside the drawer
- does not show a success toast
- keeps the form hidden until the user dismisses the drawer
- resets the form state only when the drawer is closed
- invalidates these React Query keys:
  - `["unified-transactions"]`
  - `["category-transactions"]`
  - `["eligible-unified-transactions"]`
  - `["account-transactions"]`
  - `["group-eligible-add-item-expense-transactions"]`

This refreshes the unified charts, monthly totals, category summaries, and category drilldown data. `/accounts` now reads its list from paginated unified account transactions filtered by the currently selected accounts; raw per-account and raw credit-card renderers remain unchanged elsewhere.

### Validation and API Errors

On validation failures or non-success API responses, the frontend:

- keeps the drawer open
- preserves the typed values
- shows inline field errors in Portuguese when the error maps to a form field
- shows a Portuguese submit error message when the failure is not field-specific

The flow adds no new frontend logs for expected validation or normal submit errors.

## Split Drawer Manual Mode

The `/split-group/[groupId]/items` add-item drawer has two list-step modes:

- `existing`: the current multi-select list of eligible unified transactions.
- `manual`: a manual form that reuses the `/analysis` field rules and category filtering.

Entering manual mode clears selected existing transactions. The manual draft is preserved when switching back to the existing list, switching into manual again, and going from `Defina como dividir` back to the manual form. The draft resets only when the drawer closes.

Manual mode uses the same `Despesa` / `Receita` toggle already present in the add-item drawer as the source of truth for transaction type. Changing the toggle clears an invalid category for the new type.

Submit behavior differs from `/analysis`:

- Clicking `Continuar` validates locally and moves to split definition; it does not call `POST /api/manual-transactions`.
- If the manual date is at or before the latest split checkpoint, the drawer first shows `Desfazer acerto de contas`.
- Final confirmation sends one `POST /api/transaction-splits` payload with `source: "manual"` and the embedded manual transaction.
- Closing the drawer before final confirmation creates no manual transaction and no split.
- For manual `expense` entries, the split confirm can now succeed with exactly one positive participant as long as that participant is not the payer; manual `income` entries still require more than one positive participant.

## Category Drilldown Metadata

Category drilldown items now preserve these optional fields from unified transaction payloads:

- `sourceType`
- `isManual`
- `manualTransactionId`

The drilldown list renders a `Manual` badge only when `isManual` is `true`.

## Query and View Scope

Current manual transaction UI scope is limited to the unified analysis experience on `/analysis` and the add-item drawer on `/split-group/[groupId]/items`.

In scope:

- manual transaction creation from the analysis header CTA
- unified charts and category totals refresh
- manual row badge in category drilldown
- split add-item drawer manual mode at `/split-group/[groupId]/items`

Out of scope:

- changes to raw legacy transaction aggregation outside the unified `/analysis` views
- changes to raw account transaction rendering outside `/accounts`
- changes to raw credit-card transaction rendering outside `/credit-cards`
