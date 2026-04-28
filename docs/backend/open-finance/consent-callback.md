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

## Awaited Best-Effort Sync on `provider_error` with Context

When the outcome is `provider_error` **and** `consentId` or `state` is present (indicating the user reached the bank), the callback page now **awaits** `syncConsentsAsync()` (with a 10-second wall-clock cap) instead of firing it in the background. This handles the common Celcoin case where the onboard-UI redirects with `?consentId=xxx` but no explicit status indicator, even though the consent is already `AUTHORISED` on Celcoin's side.

After the sync completes:
- If the response includes a consent matching `consentId` with status `AUTHORISED` → `SUCCESS_STATE` ("Autorização concluída!") is shown.
- If the consent is not yet `AUTHORISED` (or `consentId` is absent) → a softer "Sincronização concluída" state is shown.
- Either way the user is redirected to `/conexoes-bancos`.

If the awaited sync fails (including timeout) → the standard error UI is shown.

For all other error outcomes (`cancelled`, `invalid_state`, `expired_state`, `timeout`), no sync is triggered — the user explicitly aborted or a session-level error occurred.

## Callback Key (`callbackKey`) and State-Only Fallback

`buildCallbackKey` in `src/lib/open-finance/mobile-consent-callback.ts` produces the dedupe key used by the web callback page and the mobile deep-link flow:

- **Both `consentId` and `state` present** → `"${consentId}:${state}"` (strongest guarantee)
- **Only `state` present** → `"state:${state}"` (fallback for standard OIDC FAPI responses that do not include `consentId` — Itaú, BTG)
- **Neither present** → `undefined` (dedupe skipped)

The `"state:"` prefix avoids collisions with composite keys. The same logic is mirrored in `apps/mobile/src/open-finance/consent-callback.ts` so the native app can process a `teller://open-finance-callback?state=XYZ` deep link without requiring `consentId`.

## Diagnostic Logging (Sentry)

After the dedupe check, each non-duplicate callback fires `Sentry.captureMessage("open_finance_consent: callback_received", { level: "info" })` with:
- `codeSource`: `"hash"` | `"search"` | `"none"` — where the `code` param was found before the hash scrub
- `paramKeys`: sorted comma-joined list of all URL param keys (never values — which may contain the authorization code)
- `outcome`, `callbackKeyHash`, `route`, `isResumeFlow`

This capture is intentionally temporary (diagnostic only) and should be removed once the Celcoin callback format is confirmed in production.

## Mobile Deep-Link Flow

For mobile users with the Teller app installed, the callback page attempts a `teller://open-finance-callback?...` deep link before the web processing path. `buildMobileResumeUrl` strips both the hash (FAPI banks) and sensitive query params (`code`, `error`, `error_description`) from the resume URL to avoid leaking the authorization code into the deep link.

## Key Files

| File | Role |
|---|---|
| `src/lib/open-finance/mobile-consent-callback.ts` | `extractCallbackSearchParams`, `resolveOutcomeFromParams`, `buildMobileResumeUrl` |
| `src/app/nova-conexao/callback/page.tsx` | Hash scrubbing, outcome dispatch, best-effort sync |
| `src/lib/open-finance/mobile-consent-callback.test.ts` | Unit tests for all parsing logic |
| `src/app/nova-conexao/callback/page.test.tsx` | Integration tests for callback page business rules |
