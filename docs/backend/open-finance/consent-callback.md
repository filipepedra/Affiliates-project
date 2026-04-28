# Open Finance Consent Callback

## Overview

After the user authorizes a consent at the bank, the bank (via Celcoin's onboard UI) redirects back to `/nova-conexao/callback`. This document describes how that callback is parsed and what conventions apply.

## FAPI Mandate: `response_mode=fragment`

Every Open Finance Brasil participant declares `response_modes_supported: ["fragment"]` in their OIDC discovery endpoint (mandated by the FAPI 1.0 Security Profile). This means the authorization response arrives in the **URL fragment** (`window.location.hash`), not the query string (`window.location.search`):

```
/nova-conexao/callback#code=ABC123&id_token=eyJ...&state=XYZ
```

The callback page uses `extractCallbackSearchParams` (`src/lib/open-finance/mobile-consent-callback.ts`) to merge both sources. Query string params take precedence on key conflicts (preserving OAuth `state` if a proxy decorated the redirect URI), while hash-only params like `code` and `id_token` are added unconditionally.

## Hash Scrubbing

Immediately after `extractCallbackSearchParams` reads the fragment, the page calls `window.history.replaceState` to remove the hash from the URL. This prevents:

- Sentry `browserTracingIntegration` from capturing the authorization code in transaction names
- PostHog `$pageview` from logging `$current_url` with the code
- Browser history from retaining the raw token

This is a FAPI 1.0 Advanced §5.2.2 requirement.

## Outcome Resolution

`resolveOutcomeFromParams` in `mobile-consent-callback.ts` determines the consent outcome from the merged params:

1. **`code` present (trimmed non-empty)** → `"success"`, regardless of other params. Some banks include `error=` as an empty key in successful responses (non-RFC6749 but observed in practice).
2. **`outcome` / `status` / `result` / `error` / `error_code` / `errorCode`** (first non-empty, trimmed) → mapped via `normalizeConsentOutcome`.
3. **Nothing recognized** → `"provider_error"`.

## `access_denied` Alias

`normalizeConsentOutcome` maps `access_denied` → `"cancelled"`. This is the standard RFC 6749 error code for user-denied authorization and is distinct from `provider_error` (unexpected server failure).

## Sync Failure After Confirmed Authorization

When `code` is detected (outcome = `"success"`), the bank has authorized the consent. If the subsequent `syncConsentsAsync()` call fails (e.g., transient Celcoin API error), the callback page treats it as non-fatal: it shows `SUCCESS_STATE` and redirects to `/conexoes-bancos`. The error is captured in Sentry (`stage: "resume_failed"`, `reason: "sync_consents_failed"`). The background sync job will update the consent status when the Celcoin API recovers.

## Best-Effort Sync on `provider_error`

When the outcome is `provider_error` **and** either `consentId` or `state` is present in the params (indicating the user reached the bank), `syncConsentsAsync` is fired in the background without blocking the UI. This handles edge cases where the bank authorized the consent but the callback parser couldn't confirm it (network hiccup, unknown error param). Any failure is captured as a Sentry warning.

For all other error outcomes (`cancelled`, `invalid_state`, `expired_state`, `timeout`), no sync is triggered — the user explicitly aborted or a session-level error occurred.

## Diagnostic Logging

The `[open_finance_consent] callback_received` log includes a `codeSource` field (`"hash"` | `"search"` | `"none"`) that records where the `code` param was found before the hash scrub. This helps distinguish FAPI fragment callbacks (Itaú, BTG) from query-string callbacks (legacy banks) and missing-code scenarios in production logs.

## Mobile Deep-Link Flow

For mobile users with the Teller app installed, the callback page attempts a `teller://open-finance-callback?...` deep link before the web processing path. `buildMobileResumeUrl` strips both the hash (FAPI banks) and sensitive query params (`code`, `error`, `error_description`) from the resume URL to avoid leaking the authorization code into the deep link.

## Key Files

| File | Role |
|---|---|
| `src/lib/open-finance/mobile-consent-callback.ts` | `extractCallbackSearchParams`, `resolveOutcomeFromParams`, `buildMobileResumeUrl` |
| `src/app/nova-conexao/callback/page.tsx` | Hash scrubbing, outcome dispatch, best-effort sync |
| `src/lib/open-finance/mobile-consent-callback.test.ts` | Unit tests for all parsing logic |
| `src/app/nova-conexao/callback/page.test.tsx` | Integration tests for callback page business rules |
