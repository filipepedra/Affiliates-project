# Expo WebView Foundation (#511)

## Scope

This document covers the baseline Expo shell in `apps/mobile/` for issue `#511` plus PR1/PR2 of `#517` (auth handshake/login/logout sync + refresh/recovery guardrails).

## Runtime profile and URL policy

- Build profile selection comes from `EXPO_PUBLIC_APP_PROFILE` (`development`, `preview`, `production`).
- URL resolution priority:
  1. `EXPO_PUBLIC_WEBAPP_URL_<PROFILE>`
  2. `EXPO_PUBLIC_WEBAPP_URL`
  3. backward compatibility with `EXPO_PUBLIC_WEB_BASE_URL`
  4. dev fallback (`http://localhost:3000`) only in development profile
- Localhost targets are blocked for non-development profiles.

## EAS profiles

`apps/mobile/eas.json` defines:

- `development` -> `EXPO_PUBLIC_APP_PROFILE=development`
- `preview` -> `EXPO_PUBLIC_APP_PROFILE=preview`
- `production` -> `EXPO_PUBLIC_APP_PROFILE=production`

## WebView runtime behavior

`apps/mobile/src/webview/web-app-container.tsx` provides:

- loading state while initial navigation is in progress
- recoverable error state with retry button
- recoverable errors render as an overlay above the persisted `<WebView>`, so the user retry path calls `webViewRef.current.reload()` for a soft in-process reload
- imperative hard-remount path via `reloadCount` key bump is reserved for `forceReload`/`clearWebViewSession`, which must drop `WKWebsiteDataStore`/cookies
- **restricted navigation policy (Apple Guideline 4.2):** `onShouldStartLoadWithRequest` blocks all origins except `app.useteller.com.br` and `staging.useteller.com.br`; localhost/127.0.0.1/`*.local` are additionally allowed in `__DEV__` builds only
- allowed origins are derived at startup from `resolveWebAppUrl` in `runtime-policy.ts` (respects `EXPO_PUBLIC_WEBAPP_URL_*` overrides)
- `about:blank` remains blocked as a top-level navigation, but subframe `about:blank` requests are allowed when their `mainDocumentURL` belongs to an allowed origin; this keeps Clerk/WebKit bridge internals working without opening external top-level navigation
- each navigation request is logged as `webview.navigation_request` with `allowed: boolean` and `reason: "allowed" | "disallowed_origin" | "invalid_url"` for App Review triage
- navigation helper lives in `apps/mobile/src/webview/is-allowed-navigation.ts`
- `onFirstLoadEnd(url)` prop (Issue #1003): fires on every allowed `onLoadEnd` with the loaded URL; the host (`App.tsx`) gates single-shot semantics and matches the URL origin against the resolved web-app origin before hiding the splash, so transient navigations to the Clerk frontend API do not trigger an early hide

## Bridge contract baseline

Typed contracts live in `apps/mobile/src/bridge/contracts.ts`:

- Web -> native: `web.auth_state`, `web.logout_intent`
- Web -> native: `web.open_finance_consent_start` (abre consentimento Open Finance no browser do sistema)
- Web -> native: `web.app_stuck` — emitido por `BridgeTimeoutGuard` após 8 s de Clerk `isLoaded = false` dentro do WebView; sinaliza que um reload completo do WebView é necessário (handler nativo em #934)
- Native -> web: `native.app_lifecycle`, `native.session_hint`
- Native -> web: `native.auth_sync_stage`
- All events include protocol version `"1.0"`

`parseBridgeEventFromWeb` validates incoming payloads and drops unknown/invalid messages safely.

## Open Finance consent callback relay (#519)

- Abertura de consentimento em mobile:
  - WebView emite `web.open_finance_consent_start`.
  - Expo abre a URL de autorizacao no browser do sistema.
- Callback de provider:
  - `/nova-conexao/callback` atua como intermediario web e tenta deep-link (`teller://open-finance-callback`) de volta ao app apenas para user-agent movel (`iphone|ipad|ipod|android`).
  - Expo recebe deep-link, valida URL de resume (mesma origem) e reaponta o WebView para completar fluxo.
  - Chaves de callback repetidas (`consentId + state`) sao deduplicadas via AsyncStorage TTL no app.
  - O relay web tambem aplica dedupe local (`open_finance_callback_processed_keys_v1`, `localStorage`, TTL 24h) para evitar reprocessamento no navegador.

## Auth handshake behavior (PR1 + PR2)

- `apps/mobile/index.ts` wraps the app with Clerk Expo provider when `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` is configured.
- `preview` and `production` profiles fail fast at bootstrap if `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` is missing, preventing silent fallback to a desktop-auth path.
- When there is no native session, `apps/mobile/App.tsx` shows a native login gate with Google and Apple (`useSSO` + secure system browser), avoiding OAuth inside WebView.
- After native login, the app waits for bridge ticket synchronization before mounting the web shell, avoiding fallback to legacy web sign-in inside WebView.
- `apps/mobile/src/auth/bridge-orchestrator.ts` enforces deterministic state transitions:
  - `idle -> requesting_ticket -> bridging -> synced`
  - terminal failure: `failed`
- Handshake lock prevents concurrent sync runs while one is in flight.
- Foreground refresh checks run on `AppState -> active` and trigger re-bridge only when the session is stale.
- `web.auth_state=false` with native session present is treated as desync and triggers bounded recovery retry/backoff.
- Equivalent `web.auth_state` messages are deduped within a short window to avoid duplicate recovery loops.
- `src/components/mobile-bridge-auth-emitter.tsx` emits `web.ready` and `web.auth_state` from the authenticated shell. Also logs `clerk_slow_init_in_webview` to Sentry (warning) when Clerk takes over 3 s to initialize, firing at most once per session.
- `src/components/user-nav.tsx` emits `web.logout_intent` before web sign-out, enabling native logout synchronization.
- `src/components/bridge-timeout-guard.tsx` mounts in `Layout` (outside Suspense boundary) and emits `web.app_stuck` after 8 s if `isLoaded` is still false, enabling native-side auto-recovery (#934).

## Observability

- Internal logs are centralized in `apps/mobile/src/observability/internal-logger.ts`.
- Wrapper bootstrap, WebView load failures, and unrecoverable retry exhaustion call `captureWrapperError` (`apps/mobile/src/observability/sentry.ts`).
- Sentry initialization uses `EXPO_PUBLIC_SENTRY_DSN` and disables `sendDefaultPii`.

## Safe-area handling (web layout under WebView)

- The WebView wrapper in `apps/mobile/App.tsx` uses `SafeAreaView edges={["top"]}` from `react-native-safe-area-context` (provider registered in `apps/mobile/index.ts`). This keeps the top inset native (status bar / notch) while letting CSS own the bottom area so `env(safe-area-inset-bottom)` resolves correctly inside the web layer.
- Convention: every fixed/bottom UI in the web layout must add `env(safe-area-inset-bottom, 0px)` to its `bottom` offset, and `<main>` reserves space below the floating button. On desktop and PWA browser the inset resolves to `0`, so layout is unchanged.
- Tailwind spacing tokens in `tailwind.config.cjs` expose `safe-10` / `safe-12` / `safe-20` / `safe-32` (e.g. `bottom-safe-10`, `pb-safe-32`). Shared class strings live in `src/components/layout-classes.ts` (`TELLER_BUTTON_WRAPPER_CLASS`, `MAIN_SAFE_BOTTOM_PADDING_CLASS`, `FLOATING_BANNER_SAFE_BOTTOM_CLASS`) so component and tests reference the same source.
- Helpers: `src/app/globals.css` exposes `.safe-area-top` and `.safe-area-bottom` for the simpler padding-only cases. Use them when a component just needs to pad by the inset instead of stacking offsets.
- Current sites following the convention: `src/components/layout.tsx` (TellerButton wrapper + `<main>` padding), `src/components/network-status.tsx`, `src/components/pwa-install-prompt.tsx`. Header (`safe-area-top`) consumes the top inset on the web side, complementing the native `edges={["top"]}` configuration.
