# Home financial summary

## Overview

The home dashboard reads its financial summary from `GET /api/home/financial-summary`.
This endpoint centralizes the totals shown in the `BankAccountsOverview` card so the home no longer recomputes `Receitas` and `Gastos` in the browser.

## Contract

```ts
{
  totalBalance: number;  // bank-aware sum of availableAmount across all authorised accounts (see below)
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

`totalBalance` uses a bank-aware formula: for Itaú (COMPE 341), `automaticallyInvestedAmount` is exclusive from `availableAmount` (Fundo Automático swept fund), so both fields are summed. For all other banks, only `availableAmount` is used — other banks (e.g. Nubank) report `automaticallyInvestedAmount` as a subset of `availableAmount`, so adding them would double-count the same money.

**Guard condition for Itaú:** the sum is only applied when `automaticallyInvestedAmount !== availableAmount`. When both are equal, the invested amount is treated as inclusive (same subset behaviour as other banks), not as a separate exclusive fund. This handles Itaú Personalité accounts where the API reports the invested amount as a view of the available balance rather than a separate Fundo Automático.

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
