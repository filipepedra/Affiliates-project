# Home State

## Overview

The home screen uses `src/lib/consents/home-state.ts` to decide which primary state should be rendered from the user's Open Finance consents. The helper keeps loading, first connection, reconnection, and normal dashboard states mutually exclusive so the page does not flash an empty state before consent loading settles.

## State Decision

| State              | Condition                                                 | Home behavior                                                                |
| ------------------ | --------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `loading`          | `isLoadingConsents` is true                               | Render the home loading skeleton and do not show empty/reconnect states.     |
| `first_connection` | Consent loading is settled and the user has zero consents | Render the main empty state with CTA to `/conectar-banco`.                   |
| `reconnect`        | Consents exist, but none has status `AUTHORISED`          | Render the main reconnect state with CTA to `/nova-conexao`.                 |
| `ready`            | At least one consent has status `AUTHORISED`              | Render the normal dashboard content without a secondary reconnection banner. |

## Reconnection Behavior

The Home page only shows a reconnection prompt as the primary `reconnect` empty state when the user has consents but none of them is `AUTHORISED`.

When at least one consent is `AUTHORISED`, Home enters `ready` and renders the normal dashboard. Rejected consents in the same consent set do not create a secondary reauthorization banner on Home.

## Call Sites

- `src/app/page.tsx` calls `resolveHomeConsentState` after `useConsents()`.
- The result is memoized with `useMemo` so the primary state only changes when `consents` or `isLoadingConsents` changes.
- `ConsentReauthorizationBanner` is not rendered by Home.
