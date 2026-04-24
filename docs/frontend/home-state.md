# Home State

## Overview

The home screen uses `src/lib/consents/home-state.ts` to decide which primary state should be rendered from the user's Open Finance consents. The helper keeps loading, first connection, reconnection, and normal dashboard states mutually exclusive so the page does not flash an empty state before consent loading settles. It also returns the rejected consents that should appear in the secondary reauthorization banner while the normal dashboard remains visible.

## State Decision

| State              | Condition                                                 | Home behavior                                                            |
| ------------------ | --------------------------------------------------------- | ------------------------------------------------------------------------ |
| `loading`          | `isLoadingConsents` is true                               | Render the home loading skeleton and do not show empty/reconnect states. |
| `first_connection` | Consent loading is settled and the user has zero consents | Render the main empty state with CTA to `/conectar-banco`.               |
| `reconnect`        | Consents exist, but none has status `AUTHORISED`          | Render the main reconnect state with CTA to `/nova-conexao`.             |
| `ready`            | At least one consent has status `AUTHORISED`              | Render the normal dashboard content.                                     |

## Secondary Reauthorization Banner

`secondaryBannerConsents` is only used when the primary state is `ready`. It contains consents whose status is `REJECTED`, grouped by the same key used for institution labeling:

1. `organization.name` after trimming whitespace
2. `brandId`
3. `clientId`
4. `id`

Rejected consents remain eligible for the secondary banner even when another consent in the same group has a different status, such as `AUTHORISED` or `AWAITING_AUTHORIZATION`. This keeps the normal dashboard visible when at least one bank connection is active while still telling the user which rejected connections can be recreated.

## Call Sites

- `src/app/page.tsx` calls `resolveHomeConsentState` after `useConsents()`.
- The result is memoized with `useMemo` so the secondary banner receives a stable consent array unless `consents` or `isLoadingConsents` changes.
- `ConsentReauthorizationBanner` receives only `secondaryBannerConsents`; it is not rendered when that array is empty.
