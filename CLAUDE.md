# Repository Guidelines

## Project Overview

- Next.js (App Router) + React 18 TypeScript app for Open Finance aggregation (accounts, credit cards, transactions, consents) with Prisma/PostgreSQL, Clerk auth, background jobs via Inngest, and AI-powered transaction categorization.
- Open Finance APIs are the source of truth, but rate limits require caching data in our DB; prefer reading from DB for UI and syncing in the background when appropriate.
- Open Finance endpoint limits and date windows live in `docs/backend/open-finance/open-finance-transactions.md`.

## Environment Setup

- Copy `.env.sample` → `.env` and configure required variables before running the app.
- Credentials must never be exposed to the browser: do not add `NEXT_PUBLIC_` to secret keys (Open Finance client secrets, server tokens, etc.).
- Public URLs are OK with `NEXT_PUBLIC_` when they expose only endpoints (no tokens/secrets).

## Project Structure & Module Organization

- `src/app` houses the Next.js route tree, server components, and layout files; keep any new pages or API helpers under the appropriate segment.
- `src/components`, `src/hooks`, `src/contexts`, `src/lib`, and `src/open-finance` contain reusable UI, state management, utility helpers, and the Open Finance integrations respectively; mirror those folders when adding related logic.
- `src/inngest`, `src/instrumentation.ts`, and `middleware.ts` coordinate background jobs, instrumentation, and request guards; keep long-running utilities in `scripts/` so they can be invoked with `tsx` commands.
- Assets like Prisma schemas live under `prisma/`, while living documentation stays in `docs/` (see `docs/backend/` and `docs/backend/open-finance/`).

## Architecture & Data Flow

- Preferred data flow: Client Component → React Query hook (`src/hooks/*`) → API wrapper (`src/lib/api.ts`) → route handler (`src/app/api/*`) → serializer (`src/lib/serializers/*`) → client.
- `src/open-finance/*` is server-only (token managers, helper, external API types/requests). Never import it in client components (including anything with `"use client"`), hooks, or other browser code.
- Server endpoints should validate env/config at runtime and serialize Prisma models through `src/lib/serializers/*` before returning to the client.

## Build, Test, and Development Commands

- `npm install` to bootstrap dependencies.
- `npm run dev` to launch `next dev` on `localhost:<port>` (default: `3000`).
- `npx inngest-cli@latest dev -u http://localhost:<port>/api/inngest` to run the local Inngest worker required for all async sync flows (use the same `<port>` as `npm run dev`).
- `npm run build` / `npm start` for production builds and served releases.
- `npx tsc --noEmit` to type-check the web/server scope without emitting files (recommended before PRs because `next.config.mjs` may ignore TS/ESLint errors during build; mobile workspaces have their own type-check pipeline).
- `npm run lint` and `npm run lint:fix` rely on Next.js’ bundled ESLint rules plus `eslint-config-prettier`; run before commits.
- `npm run format` / `npm run format:check` use Prettier 3 to keep spacing and imports consistent.
- `npm run test` invokes Jest with `ts-jest`—run it after touching shared logic.
- `npm run storybook` starts Storybook locally on `localhost:6006`.
- `npm run build-storybook` generates a static Storybook build.
- Prisma helpers (`npm run db:generate`, `db:push`, `db:reset`, `db:studio`, `db:deploy`) and data scripts (`npm run db:dump-restore-local`, `sync:user`, `logdev`, etc.) belong to `scripts/`; run them with their descriptive names when updating the database layer.
- Useful scripts:
  - `npm run sync:user <user-id-or-email>` full user sync (consents, accounts, cards, transactions, unified).

## Coding Style & Naming Conventions

- TypeScript + Next.js conventions prevail: `PascalCase` for components and hook wrappers, `camelCase` for functions, and `snake_case` only in database column definitions.
- Keep routes in `src/app` folder-based and use `page.tsx`, `route.ts`, or `layout.tsx` to match Next’s convention.
- Tailwind + Shadcn/Radix components should rely on `clsx`/`cva` for conditional classes; keep styling logic near the component file.
- Run `npm run lint`/`npm run format` after edits so the shared ESLint + Prettier toolchain enforces consistent spacing, semicolons, and import ordering.
- Prefer server-safe patterns: don’t access `process.env` in client components; pass data via server components or API routes.

## Testing Guidelines

- Always create/update unit tests for any change in business rules, helpers, serializers, or validations.
- Add integration tests when the change spans more than one layer (e.g., API route + serializer, Prisma/DB, Inngest jobs, or the hook → API → serializer flow).
- Tests live alongside the code they cover (`__tests__` folders or `*.test.ts[x]`) and target business rules (e.g., categorization helpers) via Jest.
- Use the existing `jest.config.js` mapping (`^@/(.*)$` → `src/$1`) so imports remain rooted at `@/`.
- Keep each spec focused, give descriptive names (`credit-card-transaction-categorization.test.ts`), and rerun `npm run test` before merging.

## Critical Development Rules

- Open Finance: clients must only interact via API routes / internal wrappers; token managers/helpers must remain server-only.
- Transactions: when changing transaction logic, consider impacts on unified-transactions builders and related Inngest functions.
- Analytics: never hardcode keys; centralize feature-flag and analytics property names in enums/constants (UPPER_SNAKE_CASE).
- Formatting: Prettier is the source of truth; avoid manual formatting beyond Prettier settings.
- Error language policy: user-facing UI errors must be in Portuguese; logs/error reporting must be in English.

## Monitoring, Analytics & PWA

### Sentry (Errors)

- Sentry is configured for Next.js; prefer capturing unexpected errors rather than swallowing them.
- When adding new critical flows, ensure errors are captured with enough context (tags/extras) to debug, but avoid sending PII or sensitive financial data.
- If you introduce custom error handling, keep the original error available for capture/logging.

### PostHog (Browser + Server Events)

- Client-side PostHog should be initialized via the existing provider pattern and is enabled by default only in production; development/localhost can opt in with `NEXT_PUBLIC_POSTHOG_ENABLED=true`.
- Server-side PostHog usage should go through the Node client helper and must not block request/response lifecycles (best-effort delivery).
- Never hardcode keys; always read from environment variables.
- Centralize event names and shared property keys in a single module (until a formal standard exists, add a small `const`/enum map rather than inventing new strings per feature).

### Data Hygiene (PII/Sensitive Data)

- Never send tokens, secrets, raw Open Finance payloads, or detailed transaction metadata to analytics tools.
- Prefer coarse-grained, privacy-safe properties (e.g., counts, booleans, coarse categories) over raw identifiers.

### PWA / Service Worker (Serwist)

- The service worker source lives at `src/app/service-worker.ts` and is emitted to `public/service-worker.js`.
- Service worker behavior differs between dev and production; validate caching/offline behavior in a production build when changes depend on it.
- Be careful with caching: do not cache auth-protected or user-specific API responses unless you are confident it is safe and correct.

## Implementation Checklist (New Pages/Routes/Flows)

- Data flow: follow the canonical flow in [Architecture & Data Flow](#architecture--data-flow).
- Errors: ensure failures are visible (captured/logged) and return safe error responses (no secrets/PII).
- PostHog:
  - Confirm the provider/client setup is used and remains disabled in dev/localhost.
  - Prefer a small, consistent set of events for the new flow; avoid verbose properties.
- PWA:
  - If the new route/API affects caching expectations, review `src/app/service-worker.ts` patterns.
  - Avoid caching personalized/authenticated API responses by default.
  - Verify behavior in a production build if the change is cache/offline-sensitive.

## Coding agent guidance

- **Skill Activation:** When the user types a command starting with `$` followed by a skill name (e.g., `$commit`, `$pr-open`), it is an explicit instruction to activate that specific skill. Immediately invoke the activate skill tool with the requested name.

# Documentation

## Accessing external documentation

- To check Open Finance documentation use https://openfinancebrasil.atlassian.net/wiki/spaces/OF/overview.
- For other external documentation, use $context7 first. If not found or insufficient, use web search and prioritize official documentation sources.

## How to document

- Documentation entrypoint: `docs/README.md`.
- Keep new architecture notes in `docs/` under the appropriate subfolder
- Use $doc-create to create the documentation.

## Keeping documentation updated

- Documentation must reflect the current codebase behavior at all times.
- Every time you implement code changes, perform a documentation impact check before finishing the task.
- Update existing docs when behavior, architecture, APIs, data flow, jobs, environment requirements, or operational commands change.
- Create new docs when a new subsystem, flow, integration, or convention is introduced and no existing document covers it clearly.
- Keep documentation indexes synchronized when structure changes: update `docs/README.md` for new/renamed/removed docs, update the Documentation map in `AGENTS.md` for the same changes, and keep both references consistent in the same change when applicable.

## Documentation map

```
docs/
├── README.md                                  # Documentation entrypoint (index + how to navigate)
├── agent/
│   ├── README.md                              # Teller Agent basics, runtime surface, auth/thread metadata model, and observability boundaries
│   ├── admin-conversations.md                 # Admin Teller Agent conversation viewer route, access control, data scope, privacy/logging rules, API contract, and validation
│   ├── tools/
│   │   ├── build-chart.md                     # `build_chart` presentation tool contract, chart payload validation, renderer behavior, and privacy-safe logs
│   │   ├── get-user-data.md                   # `get_user_data` tool contract, SQL guardrails, execution model, and failure codes
│   │   ├── suggest-purchase-link.md           # `suggest_purchase_link` affiliate tool, deny-list, /r/[linkId] redirect, SubID attribution, env vars, and failure codes
│   │   └── web-search.md                      # Firecrawl MCP public-web tools, `web_search` UI label, source-link contract, env vars, and failure behavior
│   └── workflows/
│       └── README.md                          # Current Teller Agent workflow status and future workflow-doc boundary
├── backend/
│   ├── categorization-architecture.md         # Categorization architecture (modules, LLM caller, data flow)
│   ├── expense-splitting.md                   # Expense splitting backend (groups, splits, eligibility)
│   ├── inngest-jobs.md                        # Inngest categorization fanout + worker flow
│   ├── posthog-error-tracking.md             # Server-side PostHog Error Tracking rollout, Sentry coexistence, validation route, and Inngest verification flow
│   ├── notifications-agent-first-adr.md       # Agent-first notifications architecture, weekly digest runtime, candidate registry, and adapter boundaries
│   ├── notifications-contact-consent.md       # User contact fields + WhatsApp consent current state and audit history (PR3)
│   ├── notifications-mvp-runbook.md           # Weekly notifications MVP operation, observability, trigger, scheduler, and debug guide
│   ├── notifications-operational-persistence.md # Notifications operational schema (run/delivery, dedupe, statuses)
│   ├── notifications-whatsapp-delivery.md     # Meta Cloud WhatsApp delivery adapter and control-plane boundary
│   ├── open-finance/
│   │   ├── consent-callback.md                # Callback parsing: FAPI fragment mode, hash scrubbing, outcome resolution, awaited best-effort sync, state-only key
│   │   ├── itau-callback-root-cause-spec.md   # Root cause spec: RC-1 fire-and-forget sync, RC-2 missing consentId deep link, RC-3 Sentry diagnostics
│   │   ├── dcr-dcm-notes.md                   # DCR/DCM concepts, Celcoin flow, and ERRO_FLUXO_DCM handling notes
│   │   ├── open-finance-tokens.md             # Token model (system vs consent), flows, and where it lives in code
│   │   └── open-finance-transactions.md       # Transaction endpoints, date windows, quotas, and internal usage
│   ├── sync-open-finance-data.md              # Open Finance sync pipeline (jobs, steps, progress, modes, consent-triggered immediate replay, and global-account + UserAccountAccess model)
│   └── sync-job-state-and-progress.md          # SyncJob state semantics and mode transitions
├── frontend/
│   ├── cartoes.md                            # /credit-cards statement list on unified transactions, admin parity, Brazil-today cutoff, and installment label fallback
│   ├── components.md                          # Frontend component docs (e.g., CategoryIcon, EmptyState) and category display/style helpers
│   ├── manual-transactions.md                # Manual transaction creation drawer on /analysis, validation, badge behavior, and raw-list scope boundary
│   └── sync-open-finance-progress-bar.md      # Frontend sync bar stages vs backend stages and progress projection
├── mobile/
│   └── privacy-manifest.md                   # iOS PrivacyInfo.xcprivacy: Required Reason APIs, reason codes, exempt SDKs, NSPrivacyCollectedDataTypes decision, and maintenance guide
```
