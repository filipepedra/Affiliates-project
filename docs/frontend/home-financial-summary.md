# Home financial summary

## Overview

The home dashboard reads its financial summary from `GET /api/home/financial-summary`.
This endpoint centralizes the totals shown in the `BankAccountsOverview` card so the home no longer recomputes `Receitas` and `Gastos` in the browser.

## Contract

```ts
{
  totalBalance: number;  // sum(availableAmount + automaticallyInvestedAmount) across all authorised accounts
  income: { currentPeriodTotal: number };
  expenses: { currentPeriodTotal: number };
  creditCards: {
    totalBill: number;
    totalLimit: number;
  };
  period: {
    start: string;
    end: string;
    label: string;
  };
}
```

`totalBalance` includes `automaticallyInvestedAmount` so that accounts using Brazil's Fundo Automático sweep mechanism (e.g. Itaú) show the correct total. Banks without a sweep fund have `automaticallyInvestedAmount = 0`, so their balance is unaffected.

## Alignment with `/analysis`

- The endpoint resolves the authenticated user's `monthStartDay`.
- `income.currentPeriodTotal` and `expenses.currentPeriodTotal` preserve the same filtering and amount rules used by the `/analysis` `Receitas` and `Gastos` views, but the home computes them from a dedicated current-period query instead of the generic unified-transactions summary path.
- Expense totals exclude `DEBITO` transactions that already have a registered split settlement (`splitSettlement !== null`).
- Income totals include all `CREDITO` transactions regardless of split settlement status.
- `period.start`, `period.end`, and `period.label` always reflect the active custom month that the home summary is using.

## Scope

- Included:
  - `Saldo total`
  - `Receitas`
  - `Gastos`
  - `Fatura`
  - `Limite`
- Out of scope:
  - replacing the separate account-list query used to render the connected bank rows
  - introducing a generic dashboard summary endpoint shared by other pages
