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
- `npx tsc --noEmit` to type-check without emitting files (recommended before PRs because `next.config.mjs` may ignore TS/ESLint errors during build).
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
- DB-backed integration specs should be opt-in: gate them behind `RUN_DB_TESTS=true` and require a reachable `DATABASE_URL`, so the default `npm run test` stays deterministic in offline or sandboxed environments.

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

- Client-side PostHog should be initialized via the existing provider pattern and should remain disabled in development/localhost.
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

### Skills

- **Skill Activation:** When the user types a command starting with `$` followed by a skill name (e.g., `$commit`, `$pr-open`), it is an explicit instruction to activate that specific skill. Immediately invoke the activate skill tool with the requested name.

### Plan mode

- Write plans in English.
- When generating a plan in Plan mode, include the following information:
  - Logs: define what should be captured in Sentry vs internal logs. Focus on intent (error class / visibility), not full payload details.
  - Validation and Acceptance:
    - Describe how to start or exercise the system and what to observe. Phrase acceptance as behavior, with specific inputs and outputs. If tests are involved, say: "run <project’s test command> and expect <N> passed; the new test <name> fails before the change and passes after"
    - When the plan includes manual or UI validation, make it operational and explicit. Include exact URL(s)/route(s) and concrete observable checks. Do not use only generic wording such as "validate manually" or "visit page X".
  - (Optional) Product Analytics: list events to be added or updated. For each event, include the event name and properties.
  - (Optional) UI Reference: List all Figma links referenced while drafting this plan, each with a one-line explanation.
  - (Optional) Documentation: list all documentation to be created and/or updated. To create documentation, use `$doc-create`:
    - Root-level docs: `$doc-create <FILENAME> "<CONTEXT>"`
    - Nested docs: `$doc-create <FOLDER> <FILENAME> "<CONTEXT>"`

## Documentation

### Accessing external documentation

- To check Open Finance documentation, use https://openfinancebrasil.atlassian.net/wiki/spaces/OF/overview.
- For other external documentation, use $context7 first. If not found or insufficient, use web search and prioritize official documentation sources.

### How to document

- Documentation entrypoint: `docs/README.md`.
- Keep new architecture notes in `docs/` under the appropriate subfolder
- Use $doc-create to create the documentation.

### Keeping documentation updated

- Documentation must reflect the current codebase behavior at all times.
- Every time you implement code changes, perform a documentation impact check before finishing the task.
- Update existing docs when behavior, architecture, APIs, data flow, jobs, environment requirements, or operational commands change.
- Create new docs when a new subsystem, flow, integration, or convention is introduced and no existing document covers it clearly.
- Keep documentation indexes synchronized when structure changes: update `docs/README.md` for new/renamed/removed docs, update the Documentation map in `AGENTS.md` for the same changes, and keep both references consistent in the same change when applicable.

### Documentation map

```
docs/
├── README.md                                  # Documentation entrypoint (index + how to navigate)
├── expense-splitting.md                       # Expense splitting backend (groups, splits, eligibility)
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
│   ├── financial-snapshots.md                 # Persisted per-user financial aggregates, retention, rebuild jobs, and backfill
│   ├── inngest-jobs.md                        # Inngest categorization fanout + worker flow
│   ├── manual-transactions.md                 # Manual transaction backend flow (validation, CRUD API, unified projection, split eligibility)
│   ├── posthog-error-tracking.md              # Server-side PostHog Error Tracking rollout, Sentry coexistence, validation route, and Inngest verification flow
│   ├── notifications-agent-first-adr.md       # Agent-first notifications architecture, weekly digest runtime, candidate registry, and adapter boundaries
│   ├── notifications-contact-consent.md       # User contact fields + WhatsApp consent current state and audit history (PR3)
│   ├── notifications-mvp-runbook.md           # Weekly notifications MVP operation, observability, trigger, scheduler, and debug guide
│   ├── notifications-operational-persistence.md # Notifications operational schema (run/delivery, dedupe, statuses)
│   ├── notifications-whatsapp-delivery.md     # Meta Cloud WhatsApp delivery adapter plus inbound webhook/readiness diagnostics and normalized provider outcomes
│   ├── open-finance/
│   │   ├── account-identity-scope-adr.md      # ADR for bank-account identity scoping by brandId + external accountId, internal account selectors, and migration guardrails
│   │   ├── dcr-dcm-notes.md                   # DCR/DCM concepts, Celcoin flow, and ERRO_FLUXO_DCM handling notes
│   │   ├── itau-credit-card-bill-total-spec.md # Itaú-only root-cause and fix spec for leaked credit-card bill totals in income/expenses
│   │   ├── open-finance-tokens.md             # Token model (system vs consent), flows, and where it lives in code
│   │   └── open-finance-transactions.md       # Transaction endpoints, date windows, quotas, and internal usage
│   ├── sync-open-finance-data.md              # Open Finance sync pipeline (jobs, steps, progress, modes, consent-triggered immediate replay, and brand-scoped account + UserAccountAccess model)
│   └── sync-job-state-and-progress.md          # SyncJob state semantics and mode transitions
├── frontend/
│   ├── components.md                          # Frontend component docs (EmptyState, etc.)
│   ├── gerenciar-conta.md                     # /gerenciar-conta page + Clerk delete flow ordering and post-deletion re-signup contract
│   ├── cartoes.md                            # /cartoes statement list on unified transactions, admin parity, Brazil-today cutoff, and installment label fallback
│   ├── credit-card-summaries.md              # Canonical credit-card bill and normalized limit rules shared by `/`, `/cartoes`, and `/admin/financas`
│   ├── home-financial-summary.md             # Home summary endpoint contract and `/financas` period alignment
│   ├── home-state.md                         # Home primary state decision table and secondary consent banner rules
│   ├── manual-transactions.md                # Manual transactions on /financas plus split add-item manual mode, confirm-history flow, and validation/query refresh behavior
│   └── sync-open-finance-progress-bar.md      # Frontend sync bar stages vs backend stages and progress projection
├── mobile/
│   ├── auth-bridge.md                          # Bridge contract for native auth handshake (#517) plus dual-channel backend auth compatibility (#518)
│   ├── local-emulation-runbook.md              # Reproducible worktree setup for iOS simulator emulation (env, prebuild, pod install, pinned versions, troubleshooting)
│   ├── expo-webview-foundation.md              # Expo shell baseline for profiles, runtime guard, and resilient WebView (#511)
│   └── native-login-local-debug.md             # Local iOS runbook for native login debugging (release, deeplink, logs)
```
