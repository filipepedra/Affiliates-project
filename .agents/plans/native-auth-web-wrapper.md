# Native auth bridge for web wrapper

This plan is a living document. The sections `Progress`, `Surprises & Discoveries`, `Decision Log`, and `Outcomes & Retrospective` must be kept up to date as work proceeds.

PLANS.md lives at `.agents/PLANS.md` and this document must be maintained in accordance with it.

## Purpose / Big Picture

The goal is to make the Expo wrapper app authenticate users with native Clerk login (Google, Apple, and the existing demo email/password flow), then open the existing web app inside a WebView already signed in. After this change, a user can install the iOS or Android app, sign in using a native flow, and land in the web app without being stuck on `/demo-login` or `/sign-in` inside the WebView. This is visible by running the Expo app, logging in once, and observing the WebView load the authenticated home screen instead of the login pages.

## Progress

- [x] (2026-01-14 00:00Z) Plan drafted and reviewed with product requirements.
- [x] (2026-01-14 19:40Z) Implemented native Clerk auth screens in the Expo app with Poppins and brand colors.
- [x] (2026-01-14 20:05Z) Added the bridge API on the Next.js backend that validates a mobile JWT and issues a one-time sign-in ticket.
- [x] (2026-01-14 20:10Z) Added the web bridge page that consumes the ticket and establishes the Clerk web session.
- [x] (2026-01-14 20:20Z) Wired the WebView to re-bridge if it hits `/demo-login` or `/sign-in`.
- [x] (2026-01-14 20:30Z) Added PostHog mobile analytics, mobile env sample, and documented the bridge flow.
- [ ] (2026-01-14 21:05Z) Validate end-to-end on iOS and Android (completed: started web dev server, attempted browser validation; remaining: Expo run + confirm WebView auth).
- [ ] (2026-01-14 21:10Z) Resolve test failures unrelated to the bridge route or document them as known existing issues.

## Surprises & Discoveries

- Observation: `npm install` in `mobile/` could not write to the default npm cache due to permissions.
  Evidence: `npm ERR! code EACCES` when running `npm install` without a custom cache.
- Observation: Next.js dev server emitted `Watchpack Error (EMFILE)` while running `npm run dev`.
  Evidence: dev server logs reported file watcher limits (EMFILE) yet still started.
- Observation: `npm run test` failed due to existing timeouts in unrelated tests.
  Evidence: Jest reported failures in `groups/transaction-splits/group-invitations` and Prisma FK errors during the run.
- Observation: Native SSO failed with missing external verification redirect URL until the redirect was aligned with `expo-auth-session` defaults.
  Evidence: Expo log showed `Missing external verification redirect URL for SSO flow` before updating the redirect URL to `teller://sso-callback`.

## Decision Log

- Decision: Use a server bridge endpoint that issues a Clerk sign-in ticket, consumed by a web page to establish the web session, instead of injecting cookies directly in the WebView.
  Rationale: This is more reliable across iOS/Android and keeps tokens short-lived and one-time use.
  Date/Author: 2026-01-14 / Codex
- Decision: Use a Clerk JWT template named `mobile_bridge` (TTL 5 minutes) for the mobile app to authenticate the bridge request.
  Rationale: It provides a narrow, auditable token with explicit claims for bridge-only usage.
  Date/Author: 2026-01-14 / Codex
- Decision: Deep link scheme is `teller` and the mobile app uses `EXPO_PUBLIC_WEB_BASE_URL` for prod/staging.
  Rationale: Matches the agreed configuration and keeps environments switchable without code changes.
  Date/Author: 2026-01-14 / Codex
- Decision: The mobile login screen is a single page with Google, Apple, and demo email/password.
  Rationale: Minimizes navigation and speeds investor demos.
  Date/Author: 2026-01-14 / Codex
- Decision: Add `mobile/.env.sample` and ignore `mobile/.env` to keep public config discoverable without committing local values.
  Rationale: Avoids leaking credentials while keeping onboarding fast.
  Date/Author: 2026-01-14 / Codex
- Decision: Use `teller://sso-callback` as the Clerk native redirect URL and generate it via `expo-auth-session`.
  Rationale: Clerk Expo expects an external verification redirect URL that matches the `AuthSession` callback path.
  Date/Author: 2026-01-14 / Codex

## Outcomes & Retrospective

- Outcome: Mobile native sign-in, bridge API, and bridge page are implemented; WebView re-bridge logic and PostHog instrumentation are in place.
  Remaining: Validate in Expo on iOS/Android and confirm WebView loads an authenticated session; re-run tests once existing failures are addressed.
  Date/Author: 2026-01-14 / Codex

## Context and Orientation

The repository is a Next.js (App Router) web app with Clerk auth and a minimal Expo wrapper app under `mobile/`. The Expo app currently renders a single `WebView` in `mobile/App.tsx`, pointing at a hard-coded URL. The web app uses `@clerk/nextjs` and has a demo email/password flow at `src/app/demo-login/page.tsx` with `DemoLoginForm` in `src/components/demo-login-form.tsx`. The web layout sets the Poppins font in `src/app/layout.tsx` and brand colors via CSS variables in `src/app/globals.css`. The web app’s Clerk middleware is `src/middleware.ts`.

The new bridge flow will add:

- A mobile-native login screen and Clerk provider inside the Expo app.
- A Next.js API route that validates a mobile JWT and returns a one-time sign-in ticket.
- A Next.js page that consumes the ticket and creates the web session.
- A WebView URL interception that triggers a re-bridge if the user lands on `/demo-login` or `/sign-in`.

“Bridge” means: a short-lived, one-time token exchange that lets the native app establish a valid web session without showing the web login UI.

## Plan of Work

### Code

First, add native authentication in the Expo app under `mobile/`. Create a small `mobile/src` structure for clarity: `mobile/src/screens/AuthScreen.tsx`, `mobile/src/screens/WebWrapper.tsx`, `mobile/src/theme.ts`, and `mobile/src/analytics/` modules. Set up a `ClerkProvider` from `@clerk/clerk-expo` in `mobile/App.tsx`, using the publishable key from `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` and a `tokenCache` backed by `expo-secure-store`. Use `SignedIn`/`SignedOut` to switch between the native auth screen and the WebView screen. The auth screen must use Poppins and the brand palette derived from `src/app/globals.css` (light mode values). Error messages shown to users must be in Portuguese, and logs must be in English.

Implement the native login UI as a single page: buttons for Google and Apple using Clerk Expo’s SSO flow, plus the demo email/password fields that reproduce `/demo-login`. For SSO, use the Clerk Expo `useSSO` flow and the Expo web browser helpers. For demo login, use `useSignIn` with a password strategy matching the web flow (identifier + password). On success, transition to the WebView. If the login fails, show a Portuguese error (“Email ou senha inválidos” or “Não foi possível entrar. Tente novamente.”) and log the error in English.

Next, implement the bridge API in the web app. Create `src/app/api/mobile/session/bridge/route.ts` (POST) to accept an `Authorization: Bearer <jwt>` header from the mobile app. Validate environment configuration at runtime, then verify the JWT using Clerk server helpers. Require the token to include a custom claim (e.g., `teller_bridge: true`) defined in the `mobile_bridge` Clerk JWT template. If valid, create a one-time sign-in ticket using Clerk’s backend sign-in token API (short TTL, e.g. 300 seconds). Return JSON with `{ ticket, bridgeUrl }`, where `bridgeUrl` is `https://app.useteller.com.br/mobile-bridge?ticket=...` (or staging equivalent). Errors should be logged in English and respond with a safe, non-PII JSON error shape.

Add a web bridge page at `src/app/mobile-bridge/page.tsx` as a client component. It reads the `ticket` query param, uses `useSignIn` with the `ticket` strategy, then calls `setActive` to establish the session. Show a minimal loading UI while processing, handle invalid/missing tickets with a Portuguese message, and redirect to `/` on success. This page is only used by the WebView to establish the web session and should not expose any sensitive values beyond the one-time ticket.

Wire up the WebView in `mobile/src/screens/WebWrapper.tsx`. On app start or after login, call the bridge API to get the `bridgeUrl`, then load it in the WebView. In `onShouldStartLoadWithRequest`, detect navigation to `/demo-login` or `/sign-in`. If the native session exists, trigger re-bridge and reload the WebView with a fresh `bridgeUrl`. If the native session is missing, route back to the native auth screen. Include a retry counter and a user-friendly Portuguese error if bridging fails repeatedly.

Configure environment and auth plumbing. Add `scheme: "teller"` to `mobile/app.json`, and ensure the Clerk dashboard has Native application settings enabled with redirect URL `teller://sso-callback`. Register Google and Apple in Clerk for native. Create the `mobile_bridge` JWT template in Clerk with TTL 5 minutes and a custom claim `teller_bridge: true`. Add mobile environment variables via `mobile/.env` (or `app.json` extra) for `EXPO_PUBLIC_WEB_BASE_URL`, `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`, `EXPO_PUBLIC_POSTHOG_KEY`, and `EXPO_PUBLIC_POSTHOG_HOST`. Keep secrets server-side only.

Add PostHog analytics for the mobile flow. Create `mobile/src/analytics/events.ts` with centralized event names and properties. Add a small `PostHogProvider` or client initializer in the mobile app that is disabled in development (`__DEV__ === true`). Track at least: sign-in started/succeeded/failed, bridge started/succeeded/failed, and “webview_redirected_to_login”.

Finally, document the bridge in `docs/mobile/auth-bridge.md` and update `docs/README.md` to link it. Since new documentation is added, update `AGENTS.md` to mention the doc in the documentation map if needed.

### Product Analytics (optional)

- Event: `mobile_auth_sign_in_started`
  Properties: `method` ("google" | "apple" | "demo"), `env` ("prod" | "staging")
- Event: `mobile_auth_sign_in_succeeded`
  Properties: `method`, `env`
- Event: `mobile_auth_sign_in_failed`
  Properties: `method`, `env`, `error_code`
- Event: `mobile_bridge_started`
  Properties: `env`
- Event: `mobile_bridge_succeeded`
  Properties: `env`
- Event: `mobile_bridge_failed`
  Properties: `env`, `error_code`
- Event: `webview_redirected_to_login`
  Properties: `path`, `env`

### Logs

- Sentry: capture unexpected server errors in the bridge API (no tokens or PII).
- Logs: log bridge failures in English (include request id and high-level reason, but no token content).

## Diagram

flowchart TD
  subgraph Mobile[Expo App]
    A[App inicia] --> B{Sessao nativa ativa?}
    B -- Nao --> C[Login nativo\nClerk Expo + telas RN]
    C --> D[Clerk SDK nativo]
    D --> E[Obter JWT bridge\nmobile_bridge]
    B -- Sim --> E
    E --> F[Chamar backend\nsession bridge token]
    F --> G[Backend valida JWT\ncom Clerk]
    G --> H[Cria ticket de sign-in\n(Clerk sign-in token)]
    H --> I[Abrir WebView\n/mobile-bridge?ticket=...]
  end

  subgraph Web[Web App]
    I --> J[mobile-bridge\nconsome ticket]
    J --> K[Clerk cria sessao web]
    K --> L[Redirect para /]
    L --> M[Usuario logado]
  end

  M --> N[WebView navega]
  N --> O{Caiu em\n/demo-login ou /sign-in?}
  O -- Sim --> P{Sessao nativa existe?}
  P -- Sim --> E
  P -- Nao --> C

## Figma (optional)

- None.

## Concrete Steps

1) Install mobile dependencies.

   From `/Users/thomaspatriciomachado/Github/worktrees/expo-app/mobile` run:

     npm install @clerk/clerk-expo expo-secure-store expo-web-browser expo-auth-session posthog-react-native expo-font @expo-google-fonts/poppins

   Expected: dependencies added to `mobile/package.json` without errors.

2) Create the mobile theme, auth screens, and WebView wrapper.

   Add:
   - `mobile/src/theme.ts` with Poppins font name and brand colors converted from `src/app/globals.css`.
   - `mobile/src/screens/AuthScreen.tsx` (Google/Apple buttons + demo login).
   - `mobile/src/screens/WebWrapper.tsx` (WebView + bridge logic).
   - `mobile/src/analytics/` modules for PostHog client and event constants.

   Update `mobile/App.tsx` to wrap everything in `ClerkProvider`, load fonts, and route between signed-in and signed-out states.

3) Configure Expo deep linking and environment variables.

   Update `mobile/app.json`:
   - Add `scheme: "teller"`.
   - Ensure iOS/Android identifiers remain unchanged.

   Add `mobile/.env` (or `app.json` extra) with:
   - `EXPO_PUBLIC_WEB_BASE_URL=http://192.168.0.101:3000` (dev)
   - `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY=...`
   - `EXPO_PUBLIC_POSTHOG_KEY=phc_i37PnlIK8mIiz93Cn7o4tFrT4xezXRh4jcVAibh1lyw`
   - `EXPO_PUBLIC_POSTHOG_HOST=https://us.i.posthog.com`

4) Configure Clerk for native OAuth and JWT template.

   In the Clerk dashboard:
   - Enable Native Applications.
   - Add redirect URL `teller://sso-callback`.
   - Ensure Google and Apple are enabled for native.
   - Create JWT template `mobile_bridge` with TTL 5 minutes and claim `teller_bridge: true`.

5) Add the bridge API route in the web app.

   Create `src/app/api/mobile/session/bridge/route.ts` with:
   - Bearer token validation via Clerk server helpers.
   - Required custom claim check.
   - Creation of a one-time sign-in ticket.
   - JSON response containing `ticket` and `bridgeUrl`.

6) Add the web bridge page.

   Create `src/app/mobile-bridge/page.tsx` to consume `ticket` and establish a Clerk web session, then redirect to `/`.

7) Wire the WebView re-bridge behavior.

   In `mobile/src/screens/WebWrapper.tsx`, intercept navigation to `/demo-login` or `/sign-in`. If native session exists, call the bridge API again; otherwise, return to the auth screen.

8) Add analytics and docs.

   - Track the events listed in Product Analytics.
   - Create `docs/mobile/auth-bridge.md` and update `docs/README.md` and `AGENTS.md` accordingly.

## Tests

- Add `src/app/api/mobile/session/bridge/route.test.ts` with mocked Clerk helpers to cover:
  - Missing/invalid token returns 401.
  - Token missing `teller_bridge` claim returns 403.
  - Valid token returns a ticket and bridge URL.
- Run `npm run test` from the repo root and expect the new test to pass.

## Validation and Acceptance

- Start the web app: from repo root run `npm run dev`.
- Start Expo: from `mobile` run `npm run ios` and `npm run android`.
- iOS: Sign in with Google or Apple, confirm the WebView loads `https://app.useteller.com.br` (or dev URL) with an authenticated session.
- Android: Repeat the same flow and confirm no web login page is shown.
- Force the WebView to navigate to `/demo-login` and confirm the app re-bridges automatically when a native session exists.
- Run `npm run test` and confirm all tests pass.

## Idempotence and Recovery

All steps are additive and safe to rerun. If the bridge fails, revert to the previous WebView-only `mobile/App.tsx` and remove the new routes. If OAuth configuration is incorrect, fix the Clerk dashboard settings and retry without code changes.

## Artifacts and Notes

Example expected API response:

  { "ticket": "<short-lived-ticket>", "bridgeUrl": "https://app.useteller.com.br/mobile-bridge?ticket=<ticket>" }

## Interfaces and Dependencies

- Mobile dependencies: `@clerk/clerk-expo`, `expo-secure-store`, `expo-web-browser`, `expo-auth-session`, `posthog-react-native`, `expo-font`, `@expo-google-fonts/poppins`.
- Web dependencies: existing `@clerk/nextjs` server helpers and backend sign-in token API.

Interfaces to define:

- In `mobile/src/analytics/events.ts`:

    export const MobileAnalyticsEvents = {
      authSignInStarted: "mobile_auth_sign_in_started",
      authSignInSucceeded: "mobile_auth_sign_in_succeeded",
      authSignInFailed: "mobile_auth_sign_in_failed",
      bridgeStarted: "mobile_bridge_started",
      bridgeSucceeded: "mobile_bridge_succeeded",
      bridgeFailed: "mobile_bridge_failed",
      webviewRedirectedToLogin: "webview_redirected_to_login",
    } as const;

- In `mobile/src/lib/bridge.ts` (or equivalent):

    export async function fetchBridgeUrl(opts: {
      baseUrl: string;
      token: string;
    }): Promise<{ bridgeUrl: string; ticket: string }>;

- In `src/app/api/mobile/session/bridge/route.ts`:

    export async function POST(request: NextRequest): Promise<NextResponse>;

- In `src/app/mobile-bridge/page.tsx`:

    export default function MobileBridgePage(): JSX.Element;

At the end of implementation, the WebView must load a URL that results in an authenticated session without showing the web login UI.

Change note (2026-01-14): Initial plan created and saved.
Change note (2026-01-14): Updated plan progress, surprises, decisions, outcomes, and diagram to reflect implemented bridge API, mobile screens, analytics, and current validation status.
Change note (2026-01-14): Updated redirect URL guidance to `teller://sso-callback` and noted the SSO error that prompted the change.
