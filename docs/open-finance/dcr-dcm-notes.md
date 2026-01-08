# DCR & DCM Notes

## Overview

This note explains why `ERRO_FLUXO_DCM` happens in our Celcoin-based Open Finance flow, what DCR/DCM mean in practice, and what the realistic recovery options are (given that Celcoin owns the issuer-side registration calls).

## What are DCR and DCM?

- **DCR (Dynamic Client Registration)** is the process that dynamically registers the client (`dc-*`) for our consent with the issuer (e.g., Itaú). It generates `client_id`, `client_secret`, and maintains the application registration that will use those credentials.
- **DCM (Dynamic Client Management)** is the step that keeps that client up to date: every time we request a token (via Celcoin), they perform a `PUT /register/{dc-id}` to revalidate the existing client. If the issuer revokes or expires the `dc-*`, this update fails with `ERRO_FLUXO_DCM`.
- **Note**: the `dc-*` (DCR client) is not stored in our database; it lives inside Celcoin, which associates it with each `consentId` during onboarding.

## Flow between Teller, Celcoin, and the issuer

1. `teller` calls `openFinanceTokenManager` (`src/open-finance/api.ts`) with the `consentId`, and that class triggers `requestOpenFinanceToken` (`src/open-finance/helper.ts`). The payload includes `client_id`, `client_secret`, and `scope=consent:<consentId>` sent to `${NEXT_PUBLIC_CELCOIN_API_URL}/api/open-keys/token`.
2. Celcoin identifies the consent and its registered `dc-*`, then performs `PUT /register/{dc-id}` at the issuer to revalidate the client and enforces `scope=consent:<consentId>` to match the resource scope.
3. With the `dc-*` validated, Celcoin exchanges the client credentials for an `access_token` and returns it to `teller`.
4. Teller uses that token to call Celcoin-exposed endpoints (`accounts`, `credit-cards-accounts`, etc.), and those requests are forwarded to the issuer using the updated DCR.
5. `ERRO_FLUXO_DCM` happens when the issuer rejects `PUT /register/{dc-id}` and therefore prevents the token from being issued; recovery requires recreating the DCR/consent.

## How this relates to the consent flow

- Each consent (`consentId`) binds the user to permissions/resources and to the DCR client created during onboarding. The token is always requested as `scope=consent:<consentId>`, so Celcoin uses the DCR associated with that consent to issue the `access_token`.
- If the DCR is revoked, even if a token is issued, calls like `GET /accounts` or `.../credit-cards-accounts` will fail with `ERRO_FLUXO_DCM` because the issuer rejects the client.
- Creating a new consent makes Celcoin run the DCR flow again and obtain a fresh valid `dc-*`, resolving the error until the issuer revokes it again.

## How to avoid relying on the user creating a new consent

- **Note**: this workflow must run on Celcoin’s side, because only they control `PUT /register/{dc-id}` / `POST /register` against the issuer; we only receive the resulting token.

1. Detect `ERRO_FLUXO_DCM` and automatically recreate the DCR: if `PUT` fails, call Celcoin to delete the `dc-*` and run a new `POST /register`, updating the consent.
2. Monitor DCRs in Celcoin’s backend to identify which consents need regeneration before the user syncs.
3. When feasible, implement a direct Open Finance integration without Celcoin—then we can store `dc-*` in our database and control the DCR/consentId lifecycle ourselves.

## What our code does

- `openFinanceTokenManager` (`src/open-finance/openFinanceTokenManager.ts`) orchestrates token issuance/refresh by calling `requestOpenFinanceToken` (`src/open-finance/helper.ts`). That request sends `client_id`, `client_secret`, and `scope=consent:<consentId>` to Celcoin.
- Our backend does not see `PUT /register/{dc-id}` because it happens on Celcoin’s side during `requestOpenFinanceToken`.
- We use one token-manager instance per `consentId`; `consentScope` is the `consentId` itself.

## Current fallbacks and limitations

- The recent change (fallback to `/transactions-current`) only helps after the token and DCR are valid; it does not fix `ERRO_FLUXO_DCM` because that failure happens before we can fetch accounts/cards.
- Until the DCR is recreated, the only guaranteed recovery is to revoke the consent and run onboarding again.
