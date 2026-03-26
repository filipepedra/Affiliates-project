# Expo WebView Foundation (#511)

## Scope

This document covers the baseline Expo shell in `mobile/` for issue `#511`.
It intentionally excludes full Clerk native authentication, which is planned for `#517`.

## Runtime profile and URL policy

- Build profile selection comes from `EXPO_PUBLIC_EAS_BUILD_PROFILE` (`development`, `preview`, `production`).
- URL resolution priority:
  1. `EXPO_PUBLIC_WEBAPP_URL_<PROFILE>`
  2. `EXPO_PUBLIC_WEBAPP_URL`
  3. backward compatibility with `EXPO_PUBLIC_WEB_BASE_URL`
  4. dev fallback (`http://localhost:3000`) only in development profile
- Localhost targets are blocked for non-development profiles.

## EAS profiles

`mobile/eas.json` defines:

- `development` -> `EXPO_PUBLIC_EAS_BUILD_PROFILE=development`
- `preview` -> `EXPO_PUBLIC_EAS_BUILD_PROFILE=preview`
- `production` -> `EXPO_PUBLIC_EAS_BUILD_PROFILE=production`

## WebView runtime behavior

`mobile/src/screens/WebAppContainer.tsx` provides:

- loading state while initial navigation is in progress
- recoverable error state with retry button
- controlled reload via retry counter
- permissive navigation policy for this foundation phase

## Bridge contract baseline

Typed contracts live in `mobile/src/lib/bridge-contract.ts`:

- Web -> native: `web.auth_state`, `web.logout_intent`
- Native -> web: `native.lifecycle`, `native.session_hint`
- All events include protocol version `1`

`parseBridgeEventFromWeb` validates incoming payloads and drops unknown/invalid messages safely.

## Observability

- Internal logs are centralized in `mobile/src/lib/runtime-logger.ts`.
- Wrapper bootstrap, WebView load failures, and unrecoverable retry exhaustion call `captureMobileException` (`mobile/src/lib/observability.ts`).
- Sentry initialization uses `EXPO_PUBLIC_SENTRY_DSN` and disables `sendDefaultPii`.
