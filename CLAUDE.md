# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Next.js (App Router) + React 18 TypeScript app for Open Finance aggregation (accounts, credit cards, transactions, consents) with Prisma/PostgreSQL, Clerk auth, background processing via Inngest, and AI-powered transaction categorization. The core concept: Open Finance API is the source of truth, but rate limits require caching all data in our own database for backup display and customization.

For detailed Open Finance transaction endpoint limits and usage patterns, see `docs/backend/open-finance/open-finance-transactions.md`.

## Common Commands

**Development:**

- `npm run dev` - Start dev server
- `npm run build` - Build production bundle
- `npm start` - Start production server
- `npx tsc --noEmit` - Type-check without emitting files

**Code Quality:**

- `npm run lint` - Lint code
- `npm run lint:fix` - Auto-fix lint issues
- `npm run format` - Format with Prettier
- `npm run format:check` - Check Prettier formatting

**Testing:**

- `npm test` - Run all Jest tests
- `npm test -- src/open-finance/api.test.ts` - Run single test file
- `npm test -- -t "token manager"` - Run tests matching pattern
- `npm test -- --watch` - Watch mode

**Database (Prisma):**

- `npm run db:studio` - Open Prisma Studio GUI
- `npm run db:generate` - Generate Prisma client
- `npm run db:push` - Sync schema to database (local development)
- `npm run db:deploy` - Deploy migrations (production)
- `npm run db:reset` - Reset database (local only - destructive)

**Scripts:**

- `npm run sync:user <user-id-or-email>` - Full user data sync (consents, accounts, cards, transactions, unified)
- `npm run consents:revoke-unhealthy <email>` - Check consent health for user
- `npm run sync:consents <email>` - Sync user consents
- `npm run mcc:categorize` - Categorize MCC codes
- `npm run db:status` - Check database status

## Environment Setup

Copy `.env.sample` to `.env` and configure:

**Required:**

- `DATABASE_URL` - PostgreSQL connection string
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` - Clerk auth (client-safe)
- `CLERK_SECRET_KEY` - Clerk auth (server-only)

**Open Finance (server-only credentials - no `NEXT_PUBLIC_` prefix):**

- `CELCOIN_RP_CLIENT_ID` - OAuth client ID
- `CELCOIN_RP_CLIENT_SECRET` - OAuth secret

**Open Finance (public URLs - `NEXT_PUBLIC_` prefix is OK because only endpoints are exposed):**

- `NEXT_PUBLIC_CELCOIN_API_URL` - Celcoin base API URL for helper scripts and client-side monitoring (no sensitive tokens)
- `NEXT_PUBLIC_CELCOIN_API_URL_CONSENT` - Consent base URL used for consent flows and docs
- `ONBOARD_API_URL` - Onboard endpoint (server only; keep without `NEXT_PUBLIC_` if not needed in the browser)

**Optional:**

- `GOOGLE_API_KEY` - For LLM-based categorization
- `SENTRY_AUTH_TOKEN` - For source map uploads
- `NEXT_PUBLIC_SEGMENT_WRITE_KEY` - Segment analytics
- `NEXT_PUBLIC_POSTHOG_KEY` - PostHog analytics

## Architecture

### Data Flow

1. **Client (Browser)** → calls hooks in `src/hooks/*` (React Query)
2. **Hooks** → call API wrappers in `src/lib/api.ts`
3. **API wrappers** → call route handlers in `src/app/api/*`
4. **Route handlers** → use Open Finance client (`src/open-finance/api.ts`) or Prisma
5. **Response** → serialized via `src/lib/serializers/*` before returning to client

### Directory Structure

**`src/app/`** - Next.js App Router

- `api/*` - Route handlers (server-side endpoints)
  - `open-finance/*` - Open Finance proxy endpoints
  - `consents/*` - Consent management
  - `accounts/*` - Account data
  - `unified-transactions/*` - Transaction aggregation
  - `inngest/` - Inngest webhook endpoint
- Page routes: `financas/`, `cartoes/`, `categorias/`, etc.

**`src/open-finance/`** - Open Finance Integration (SERVER-ONLY)

- `api.ts` - HTTP client, types, and external API requests (most entry points)
- `helper.ts` - Token request helper and shared error logging
- `tokenManager.ts` - Token lifecycle management
- `openFinanceTokenManager.ts` - Extended token manager
- `tokenHealthMonitor.ts` - Token health monitoring
- **CRITICAL:** Never import these in client components

**`src/lib/`** - Business Logic

- `api.ts` - Internal API wrappers (client calls these)
- `serializers/*` - Transform DB models for client consumption
  - `account.ts`, `consent.ts`, `transaction.ts`, `credit-card.ts`, etc.
- `transactions/` - Transaction domain logic
  - `unified-transactions/` - Unified transaction model
  - `categorization/` - AI-powered categorization pipeline
    - `account-transaction-categorization.ts`
    - `credit-card-transaction-categorization.ts`
    - `transaction-categorization-with-cache.ts`
    - `llm-caller.ts` - LLM integration
  - `analysis/` - Transaction analysis utilities
  - `grouping/` - Transaction grouping logic
  - `export/` - Export functionality
  - `date-utils.ts` - Date manipulation
- `ai/*` - AI/LLM integrations
- `prisma.ts` - Prisma client singleton
- `analytics.ts` - Analytics tracking
- `bank-helper.ts`, `brasil-api.ts` - External service helpers

**`src/inngest/`** - Background Jobs

- `client.ts` - Inngest client configuration
- `functions/categorize-transactions.ts` - Transaction categorization job
- Exposed via API route at `src/app/api/inngest/route.ts`

**`src/hooks/`** - React Query Hooks

- `use-accounts.ts` - Account data fetching
- `use-consents.ts` - Consent management
- `use-all-transactions.ts` - All transactions
- `use-credit-cards.ts` - Credit card data
- `use-sync-transactions.ts` - Transaction syncing
- `use-bank-connection.ts` - Bank connection flow

**`src/components/`** - UI Components (shadcn/Radix-based)

**`prisma/`** - Database

- `schema.prisma` - Database schema defining:
  - `User`, `Consent`, `Account`, `Transaction`
  - Credit Card domain: `CreditCard`, `CreditCardBill`, `CreditCardLimits`, `CreditCardTransaction`
  - `UnifiedTransaction` - Aggregated view across all sources
  - `Resource`, `PaymentMethod`, etc.
- `migrations/` - Migration history

**`scripts/`** - Utility Scripts

- `check-consents/` - Consent health checking
- `sync-consents/` - Consent synchronization
- Database maintenance scripts

### Key Architectural Patterns

**Security: Server-Only Open Finance**

- Open Finance credentials NEVER have `NEXT_PUBLIC_` prefix
- Clients access via API routes (`/api/open-finance/*`, `/api/consents/create`)
- Token management happens exclusively server-side
- Never import `src/open-finance/*` in client components

**Data Access Pattern:**

```
Client Component → Hook (React Query) → API Wrapper (src/lib/api.ts) → Route Handler (src/app/api/*) → Serializer → Client
```

**Transaction Categorization:**

1. Transactions synced from Open Finance or created manually
2. Inngest job triggers categorization (`functions/categorize-transactions.ts`)
3. Categorization pipeline uses LLM with caching (`categorization/*`)
4. Results stored in DB, displayed via serializers

**Unified Transactions:**

- Aggregates data from both `Transaction` (account) and `CreditCardTransaction`
- Built via `src/lib/transactions/unified-transactions/*`
- Provides single view across all financial data

## Testing

- **Framework:** Jest with ts-jest (default `testEnvironment: "jsdom"`; see `jest.config.js`)
- **Path Alias:** `@/*` maps to `src/*` (configured in tsconfig and jest.config.js)
- **Test Location:** Tests live near code (e.g., `src/open-finance/*.test.ts`)
- **Running Tests:** See commands above

## Configuration Files

**`next.config.mjs`:**

- Serwist PWA setup (service worker from `src/app/service-worker.ts`)
- Sentry integration with source maps
- Bundle analyzer (enable with `ANALYZE=true npm run build`)
- Image optimization disabled (`unoptimized: true`)
- API rewrites for token endpoint and PostHog proxy
- TypeScript/ESLint errors ignored during builds (see `ignoreBuildErrors` / `ignoreDuringBuilds`)

**`tsconfig.json`:**

- `strict: true`
- `moduleResolution: "bundler"`
- Path alias: `@/*` → `src/*`

**`jest.config.js`:**

- ts-jest preset
- `@/*` alias mapped to `<rootDir>/src`

**Formatting:**

- Prettier controls all formatting (see `.prettierrc.json`)
- Do not manually adjust formatting beyond Prettier settings

## Critical Development Rules

**PostHog/Analytics:**

- Never hardcode API keys - always read from environment
- Centralize feature flag and analytics property names in enums/constants (UPPER_SNAKE_CASE)
- Gate flag-dependent code on validated values

**Open Finance Integration:**

- All external API types and requests live under `src/open-finance/*` (primarily `api.ts` and `helper.ts`)
- Token management in `tokenManager.ts` and `openFinanceTokenManager.ts`
- Clients request institutions via `GET /api/open-finance/institutions`
- Consent creation via `POST /api/consents/create`
- **NEVER import token managers or helpers in client components**

**Transaction Logic:**

- When changing transaction logic, update both unified-transactions builders AND related Inngest functions
- Categorization uses LLM with caching - modify pipeline in `src/lib/transactions/categorization/*`

**Security Best Practices:**

- Validate credential configuration at runtime in API routes
- Environment variables with credentials MUST NOT have `NEXT_PUBLIC_` prefix (except public keys)
- Use `src/lib/api` wrappers or API routes instead of direct Open Finance imports

**Data Serialization:**

- Server APIs in `src/app/api/*` use serializers from `src/lib/serializers/*`
- UI accesses data via hooks in `src/hooks` (not raw fetches)
- Serializers shape DB data for client consumption

**Error Messaging:**

- User-facing UI errors must be in Portuguese
- Logs/error reporting must be in English

## Monitoring & Analytics

- **Sentry:** Error tracking configured in `next.config.mjs`
  - Requires `SENTRY_AUTH_TOKEN` for source map uploads
  - Still captures runtime errors without uploads
- **Segment:** Analytics via `@segment/analytics-next`
- **PostHog:** Optional analytics with asset/API proxy rewrites

## PWA Support

- Configured via `@serwist` in `next.config.mjs`
- Service worker source: `src/app/service-worker.ts`
- Output: `public/service-worker.js`
- Disabled in development mode
