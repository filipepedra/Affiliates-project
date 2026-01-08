# WARP.md

This file provides guidance to WARP (warp.dev) when working with code in this repository.
``

Project scope

- Next.js (App Router) + React 18 TypeScript app for Open Finance aggregation (accounts, credit cards, transactions, consents) with Prisma/PostgreSQL, Clerk auth, Sentry monitoring, Segment analytics, optional PostHog, PWA via Serwist, background jobs via Inngest.

Common commands

- Install deps: npm install
- Dev server: npm run dev
- Build: npm run build
- Start (prod): npm run start
- Lint: npm run lint
- Lint (fix): npm run lint:fix
- Format (write/check): npm run format / npm run format:check
- Type-check: npx tsc --noEmit
- Tests (all): npm test
- Tests (single file): npm test -- src/open-finance/api.test.ts
- Tests (match name): npm test -- -t "token manager"
- Watch tests: npm test -- --watch
- Prisma Studio: npm run db:studio
- Prisma generate: npm run db:generate
- Prisma push (sync schema to DB): npm run db:push
- Prisma migrate reset (local only): npm run db:reset
- Deploy migrations: npm run db:deploy
- Consents health check: npm run consents:revoke-unhealthy <email>
- Sync user consents: npm run sync:consents <email>

Environment

- Copy .env.sample to .env.local and configure per .env.sample (see comments for each section).
- Open Finance credentials (CELCOIN*RP_CLIENT_SECRET, CELCOIN_RP_CLIENT_ID, ONBOARD_API_URL) are kept server-only—never use NEXT_PUBLIC* prefix.
- Token requests and consent creation happen exclusively server-side via API routes at `/api/open-finance/*` and `/api/consents/create`.
- Required: DATABASE_URL (local), NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY.
- Optional: GOOGLE_API_KEY (for LLM), SENTRY_AUTH_TOKEN (for error tracking).

Architecture overview

- App/UI (src/app, src/components)
  - Next.js App Router in src/app with server/route handlers in src/app/api/\*.
  - Reusable UI in src/components (shadcn/radix-based) and contexts in src/contexts.
  - Client data access via hooks in src/hooks (React Query) calling internal API wrappers in src/lib/api.
- Domain and services (src/lib)
  - Business logic and integrations: prisma client (src/lib/prisma), Open Finance helpers (bank-helper, brasil-api), analytics (posthog/segment), constants, validation (zod), and admin utilities.
  - Transactions domain in src/lib/transactions: unified model, categorization pipeline (categorization/_ with LLM integration via src/lib/ai/_), analysis (analysis/\*), grouping/export/date utils. Serializers in src/lib/serializers shape DB data for the UI.
  - Inngest orchestration in src/inngest: client.ts and functions (e.g., categorize-transactions) for background processing; exposed via API route at src/app/api/inngest/route.ts.
- Open Finance integration (src/open-finance)
  - HTTP client and types (api.ts), token lifecycle managers, health monitors, and tests for API/token flows.
- Persistence (prisma/)
  - PostgreSQL schema (schema.prisma) modeling Users, Consents, Accounts, Credit Card domain (accounts, bills, limits, transactions), Transactions, UnifiedTransactions. Migrations under prisma/migrations.
- Cross-cutting
  - PWA: configured via @serwist in next.config.mjs (service worker from src/app/service-worker.ts).
  - Monitoring/Analytics: @sentry/nextjs configured in next.config.mjs; Segment via @segment/analytics-next; PostHog supported with asset/API rewrites.

Testing

- Jest with ts-jest (testEnvironment=node). Path alias @/_ maps to src/_ (see tsconfig and jest moduleNameMapper). Tests live near code (e.g., src/open-finance/\*.test.ts, src/lib/transactions/\*\*/unified-transactions.test.ts).

Conventions and rules (from project rules)

- PostHog/analytics
  - Never hardcode or hallucinate API keys—always read from environment (.env).
  - Centralize feature flag and analytics property names; use enums (TS) or constant objects (JS) with UPPER_SNAKE_CASE members; gate flag-dependent code on validated values.
  - Avoid scattering the same feature flag across many callsites; if it must appear in multiple places, call it out for careful review.
- Project context
  - Primary directories: src/app (Next.js), src/hooks (data fetching/state), src/lib (business logic, serializers, transactions domain, integrations), src/open-finance (external API + token mgmt), prisma (schema/migrations), scripts (one-off utilities).
  - Prettier controls formatting; do not hand-tweak formatting beyond Prettier settings.
- Credit card backend parity (work-in-progress guidance exists in .cursor/rules/credit-card-rules.mdc) defining target API routes, serializers, and hooks that mirror accounts.

Notable configs

- next.config.mjs: enables Serwist, Sentry, bundle analyzer (ANALYZE=true), image unoptimized, and API rewrites (including PostHog asset/API proxy). Typescript/eslint errors are ignored during build for CI resilience.
- tsconfig.json: strict true, moduleResolution=bundler, path alias @/_ to src/_.
- jest.config.js: ts-jest preset, @/\* alias mapped to <rootDir>/src.
- ESLint/Prettier: see .eslintrc.json and .prettierrc.json for rules and formatting.

Operational notes

- Many server APIs live under src/app/api/_ and use serializers from src/lib/serializers/_; UI should access data via hooks in src/hooks rather than raw fetches.
- **Open Finance (Celcoin) flows are server-only**: Clients request institutions via GET `/api/open-finance/institutions` and create consents via POST `/api/consents/create`. Never import tokenManager.ts or helper.ts in client components.
- Inngest jobs are triggered via API routes or internal calls; when changing transaction logic, update both unified-transactions builders and any related Inngest functions.
- If enabling Sentry source map upload locally, ensure SENTRY_AUTH_TOKEN is set; otherwise, Sentry still captures runtime errors without uploads.
- **Security best practices**:
  - Never import src/open-finance/\* directly in client components; use src/lib/api wrappers or API routes instead.
  - Environment variables containing credentials must never have NEXT*PUBLIC* prefix (except public keys like analytics keys).
  - Validate credential configuration at runtime in API routes to catch missing env vars early.
