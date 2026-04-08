# Manual Transactions on `/financas`

## Overview

This document describes the frontend creation flow for manual transactions on `/financas`. The feature adds a reusable drawer that creates manual expense and income entries through `POST /api/manual-transactions`, refreshes unified finance queries, and exposes manual metadata in category drilldown rows. It also documents the field rules, success and error behavior, and the current scope boundary for the `Contas` view. Raw account and credit-card transaction lists remain unchanged in this iteration.

## Diagram

```mermaid
flowchart TD
  Header["/financas header CTA"] --> Drawer["Manual transaction drawer"]
  Drawer --> Form["Tipo, Valor, Data, Descrição, Categoria"]
  Form --> Validate["Client validation in Portuguese"]
  Validate -->|valid| API["POST /api/manual-transactions"]
  Validate -->|invalid| Inline["Inline field errors, keep typed values"]
  API -->|success| Invalidate["Invalidate unified transaction queries"]
  API -->|success| Refresh["Refresh charts, totals, and category drilldown"]
  API -->|error| Inline
  Refresh --> Badge["Manual badge on manual drilldown rows"]
  Refresh --> Raw["Contas recent transactions remain raw and unchanged"]
```

## Entry Points

- The CTA label is `Adicionar transação`.
- The CTA is visible only in the unified finance views:
  - `Gastos`
  - `Receitas`
  - `Resultado`
- The CTA is not shown in:
  - `Contas`
  - `Cartões`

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
  - `["group-eligible-add-item-expense-transactions"]`

This refreshes the unified charts, monthly totals, category summaries, and category drilldown data without changing raw account or credit-card lists.

### Validation and API Errors

On validation failures or non-success API responses, the frontend:

- keeps the drawer open
- preserves the typed values
- shows inline field errors in Portuguese when the error maps to a form field
- shows a Portuguese submit error message when the failure is not field-specific

The flow adds no new frontend logs for expected validation or normal submit errors.

## Category Drilldown Metadata

Category drilldown items now preserve these optional fields from unified transaction payloads:

- `sourceType`
- `isManual`
- `manualTransactionId`

The drilldown list renders a `Manual` badge only when `isManual` is `true`.

## Query and View Scope

This iteration updates only the unified finance experience on `/financas`.

In scope:

- manual transaction creation from the finance header CTA
- unified charts and category totals refresh
- manual row badge in category drilldown

Out of scope:

- changes to `useAllTransactions()`
- changes to the `Contas` recent-transactions list
- changes to raw account transaction rendering
- changes to raw credit-card transaction rendering
