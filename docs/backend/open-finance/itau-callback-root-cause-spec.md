# Spec: Itaú Consent Callback — Root Cause Analysis and Fix

## Context

After two merged PRs (#843, #847), the "Falha ao concluir autorização" error persisted
in production. This document records the confirmed root causes and the fixes shipped.

---

## Root Causes

### RC-1 — Best-effort sync was fire-and-forget (desktop + mobile)

**File:** `src/app/nova-conexao/callback/page.tsx`

When Celcoin redirects to the callback **without** an explicit success signal (no `code`,
no `status`, no `outcome`) but **with** `consentId` or `state` in the URL — the common
case when the Celcoin onboard-UI exchanges the bank `code` server-side and redirects back
with only correlation metadata — the old flow was:

1. `resolveOutcomeFromParams` returned `"provider_error"` (no recognized param found).
2. A consent sync was fired with `.catch()` — **no await** — in the background.
3. `"Falha ao concluir autorização"` was displayed **immediately**.
4. The sync completed with the consent `AUTHORISED` at Celcoin, but the result was
   **silently discarded** — the UI had already shown the error.

**Fix:** When `outcome === "provider_error"` and `consentId || state` is present:
- Show a loading state ("Verificando autorização...").
- **Await** `syncConsentsAsync()` with a 10-second wall-clock cap (`Promise.race`).
- If sync returns the specific consent as `AUTHORISED` → show `SUCCESS_STATE`.
- If sync resolves but the consent is not yet `AUTHORISED` → show a softer "Sincronização concluída" and still redirect to `/conexoes-bancos`.
- If sync fails (including timeout) → show the error.

---

### RC-2 — Mobile deep link fails when `consentId` is absent from the FAPI callback (mobile)

**Files:** `src/lib/open-finance/mobile-consent-callback.ts`,
`apps/mobile/src/open-finance/consent-callback.ts`

The standard Itaú OIDC hybrid flow sends:
```
/nova-conexao/callback#code=xxx&id_token=xxx&state=XYZ
```

`consentId` is **not** a standard OIDC parameter — it is only present if Celcoin appends
it explicitly. `buildCallbackKey` previously required **both** `consentId` and `state`,
returning `undefined` when either was missing.

Consequence on the web side: `callbackKey === undefined` → deep link built without
`consentId` or `state` → mobile app received `teller://open-finance-callback?outcome=success&resumeUrl=...` (no `callbackKey`) → App.tsx:1247 detected missing `callbackKey` → navigated to `provider_error` destination.

**Fix:** `buildCallbackKey` now accepts `state` alone as a fallback key (prefixed `state:`
to avoid collisions with composite keys):

```typescript
if (normalizedConsentId && normalizedState) return `${normalizedConsentId}:${normalizedState}`;
if (normalizedState) return `state:${normalizedState}`;
return undefined;
```

Applied in both the web (`src/lib/`) and mobile (`apps/mobile/`) code.

> **Note:** The mobile change requires a new app build and store release to take effect.
> The web fix is immediately active on deploy.

---

### RC-3 — No Sentry visibility into what URL params arrive at the callback

No capture existed for the `provider_error` path. Production failures were completely
opaque — no way to know whether `code`, `status`, or just `consentId` arrived.

**Fix:** `Sentry.captureMessage("open_finance_consent: callback_received", { level: "info" })`
added after the dedupe check (to avoid double-counting resumed callbacks), carrying:
- `codeSource`: `"hash"` | `"search"` | `"none"`
- `paramKeys`: sorted comma-joined list of URL param **keys** (never values — sensitive)
- `outcome`, `callbackKeyHash`, `route`, `isResumeFlow`

This is a temporary diagnostic; remove once the Celcoin callback format is confirmed.

---

## Architecture (confirmed by code investigation)

```
[Web] useBankConnection → POST /api/consents/create → Celcoin Smart Keys API
                                    ↓
                         { authorizationUrl, id }
                                    ↓
              window.location.assign(authorizationUrl)
                                    ↓
             [Celcoin onboard-UI handles bank auth]
                                    ↓
           Itaú authorises → Celcoin exchanges code (server-side)
                                    ↓
           Celcoin redirects → /nova-conexao/callback
           (exact format: visible in Sentry after deploy)
                                    ↓
         [Callback page] reads window.location.search + hash
```

The exact redirect format from Celcoin was unknown at the time of writing.
The Sentry diagnostic in RC-3 was added to confirm it in production.

---

## Impact and Risks

| Fix | Risk | Mitigation |
|-----|------|-----------|
| RC-1 (await sync) | Shows "Sincronização concluída" when consent is not yet AUTHORISED | User sees soft success and lands on /conexoes-bancos; background job updates status |
| RC-1 (10s timeout) | User stuck ≤10s on "Verificando..." if Celcoin is slow | Acceptable; falls through to error UI after timeout |
| RC-2 (state fallback) | `state:XYZ` hash differs from old composite hash format | No collision: `state:` prefix is distinct; existing dedupe storage unaffected |
| RC-2 mobile | Requires new app build/release | Noted; web fix is immediate |
| RC-3 (Sentry info) | Sentry quota usage | Fires once per unique callback (after dedupe); info level |

---

## Tests Added

- `buildCallbackKey(undefined, "XYZ")` → `"state:XYZ"` (web + mobile)
- Mobile deep link with `state` only → `callbackKey` is not undefined
- `provider_error` + sync returns AUTHORISED consent → "Autorização concluída!"
- `provider_error` + sync returns AWAITING consent → "Sincronização concluída"
- `provider_error` + state-only context → "Sincronização concluída" (no consentId to pin to)
- Sync fails within 10s → error UI shown
- Sync times out → error UI shown
