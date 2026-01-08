# Open Finance – Tokens (quick guide)

## Overview

This guide explains the two token types used by the project (system vs consent), when each one applies, and where they live in the code so you can diagnose auth/quota issues quickly.

The project uses two types of tokens. The most important thing is knowing WHEN to use each one.

## Two tokens, two purposes

1. System Token (`tokenManager`)

- For managing consents: create, list, revoke.
- Automatically obtained by the consent functions (you almost never call `.getToken()` yourself).

2. Consent Token (`openFinanceTokenManager`)

- For accessing user data: accounts, balances, transactions, cards.
- One token per `consentId`, managed automatically.

## When to use each

- Create/List/Revoke consents → System Token
- Access data (accounts, transactions, credit cards, etc.) → Consent Token
- In general, you do NOT need to call `.getToken()`: the internal APIs already resolve the right token.

## Everyday flows

### 1) New user (create consent)

```ts
// Uses the System Token internally
const { authorizationUrl, id: consentId } = await createConsentDirectly(
  cpf,
  brandId,
  permissions
);

// Redirect the user to authorize at the bank
redirect(authorizationUrl);

// After authorization (bank callback), use consentId to fetch data
const accounts = await accountsApi.getAllAccounts(consentId);
```

### 2) Already authorized user (active consent)

```ts
const accounts = await accountsApi.getAllAccounts(consentId);
const transactions = await accountsApi.getTransactions(consentId, accountId);
```

### 3) Multiple banks (multiple consents)

```ts
const userConsents = ["consentA", "consentB"];

const allAccounts = await Promise.all(
  userConsents.map(consentId => accountsApi.getAllAccounts(consentId))
);
```

**Important note**

- Each consent requires a separate call to the Open Finance API.
- Example: if the user has 3 consents (3 banks), fetching credit card transactions requires 3 calls — one per consentId.

```ts
const creditCardsByConsent = await Promise.all(
  consentIds.map(id => creditCardsApi.getTransactions(id, accountId, params))
);
```

## How it works under the hood (just the essentials)

- In-memory cache: tokens are not stored in the database, only in the Node.js process.
- Auto-refresh: tokens renew before they expire (with a safety margin) and on demand.
- Retry: up to 3 attempts with backoff when renewal fails.
- Concurrency: race conditions are avoided; if a refresh is already running, other calls wait.
- One token per consentId: `openFinanceTokenManager` creates/reuses an instance per consentId.
- Optional cleanup: you can clear an instance for one-off use (`openFinanceTokenManager.cleanup(consentId)`).

## Where to find it in the code

- System Token: `src/open-finance/tokenManager.ts`
- Consent Token: `src/open-finance/openFinanceTokenManager.ts`
- APIs using the tokens: `src/open-finance/api.ts` (consents, resources, etc.)

## Quick tips

- Forgot to pass the correct consentId? You may receive 401/403 or fetch data from the wrong consent.
- At high volume (many consentIds), each instance refreshes its own token independently.
- You rarely need to work with tokens directly—prefer the project’s API helpers.

## TL;DR

- Consents → System Token (automatic)
- User data → Consent Token (automatic, one per consentId)
- Multiple banks → multiple consentIds, each with its own token
- Tokens live in memory, auto-refresh, and retry with backoff
- **Important:** each consent requires a separate API call—there is no way to fetch data from multiple banks in a single request
