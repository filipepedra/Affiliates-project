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

### Segment (Browser Analytics)

- Prefer using the existing wrapper in `src/lib/analytics.ts` for page views, identification, and events.
- Keep analytics disabled in development/localhost and enabled only in production builds (follow the existing pattern).
- Do not scatter raw `analytics.track(...)` calls across the app; use helper functions and centralize event/property names.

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

- Data flow: use hooks (`src/hooks/*`) → API wrapper (`src/lib/api.ts`) → route handler (`src/app/api/*`) → serializer (`src/lib/serializers/*`).
- Errors: ensure failures are visible (captured/logged) and return safe error responses (no secrets/PII).
- Segment:
  - Add `trackPageView` for meaningful navigations (where it provides value).
  - Add `trackEvent` for key product actions (start/success/failure when applicable).
  - Use a centralized event name/property map (avoid ad-hoc strings).
- PostHog:
  - Confirm the provider/client setup is used and remains disabled in dev/localhost.
  - Prefer a small, consistent set of events for the new flow; avoid verbose properties.
- PWA:
  - If the new route/API affects caching expectations, review `src/app/service-worker.ts` patterns.
  - Avoid caching personalized/authenticated API responses by default.
  - Verify behavior in a production build if the change is cache/offline-sensitive.

# Documentation

## Accessing external documentation

- To check Open Finance documentation use https://openfinancebrasil.atlassian.net/wiki/spaces/OF/overview

## How to document

- Documentation entrypoint: `docs/README.md`.
- Keep new architecture notes in `docs/` under the appropriate subfolder
- Update Documentation map in this file (`AGENTS.md`) when creating new documentation.
- Use $doc-create to create the documentation.

## Keeping documentation updated

- Documentation must reflect the current codebase behavior at all times.
- Every time you implement code changes, perform a documentation impact check before finishing the task.
- Update existing docs when behavior, architecture, APIs, data flow, jobs, environment requirements, or operational commands change.
- Create new docs when a new subsystem, flow, integration, or convention is introduced and no existing document covers it clearly.
- If documentation is updated/created, also update `docs/README.md` index when needed and keep references consistent.

## Documentation map

```
docs/
├── README.md                                  # Documentation entrypoint (index + how to navigate)
├── backend/
│   ├── categorization-architecture.md         # Categorization architecture (modules, LLM caller, data flow)
│   ├── expense-splitting.md                   # Expense splitting backend (groups, splits, eligibility)
│   ├── inngest-jobs.md                        # Inngest categorization fanout + worker flow
│   ├── open-finance/
│   │   ├── dcr-dcm-notes.md                   # DCR/DCM concepts, Celcoin flow, and ERRO_FLUXO_DCM handling notes
│   │   ├── open-finance-tokens.md             # Token model (system vs consent), flows, and where it lives in code
│   │   └── open-finance-transactions.md       # Transaction endpoints, date windows, quotas, and internal usage
│   └── sync-open-finance-data.md              # Open Finance sync pipeline (jobs, steps, progress, modes)
├── frontend/
│   └── components.md                          # Frontend component docs (EmptyState, etc.)
```

# Coding agent guidance

## Skills

- **Skill Activation:** When the user types a command starting with `$` followed by a skill name (e.g., `$commit`, `$pr-open`), it is an explicit instruction to activate that specific skill. Immediately invoke the activate skill tool with the requested name.

## Plan mode

- In Plan mode, generate the plan as described in your agent harness, additionally include all required sections from `.agents/instructions/PLAN_REQUIRED_SECTIONS.md`.
- Use the required headings exactly as written in that file.
- Do not create equivalent duplicate sections with different names.
- If a required section is not applicable, write `N/A`.
- Write plans in English.

## Plan execution

- Suggest pragmatic improvements when they reduce risk, complexity, or ambiguity.
- Treat the approved plan as the source of intent and outcomes; adapt implementation details when needed and document meaningful deviations in the final report.
- If there are Figma links in the plan, use $figma to check each detail and implement it as closely as possible.
- If there is frontend code in the plan, follow the `## Generating frontend code` section rules.

### Test, debug and fix

#### Unit and integration tests
- Run all unit and integration tests included in the plan.
- Use logs to identify failures and fix the code.

#### E2E tests
- Apply E2E steps only when E2E validation is part of the plan scope.
- Start app using npm run dev.
- Start Inngest if needed.
- Wait for the server to be "ready".
- With $agent-browser, access the dev server URL at the port provided in npm run dev.
- Run all E2E tests included in the plan. 
- Use logs to identify failures and fix the code.
- You have access to database with $neon (developer-branch) at your disposal, use if necessary.

**Don't stop fixing until**
- All relevant tests in scope pass.
- Acceptance criteria are satisfied.

## Generating frontend code

- Do not edit shared “base/root” components in `src/components`. If a UI change is needed, update the **instance** of the component on the specific page/screen. Only modify the base component if the developer explicitly asks.
- Use existing project components by default. The list lives in `src/components` and `docs/frontend/components.md`.
- If there is no suitable project component, use **shadcn/ui** components. Only use components from other libraries if the developer explicitly asks.
- When creating a new component, add its description to `docs/frontend/components.md` following the existing format.
- Style using **Tailwind classes** directly in JSX/TSX (avoid ad-hoc CSS outside the project’s conventions).
- Add PostHog events for meaningful user actions; use centralized event/property names and include necessary properties.
- Respect Tailwind's **design tokens** (CSS variables, color/spacing scales) and keep the UI consistent with the theme.
- For frontend animations, use `framer-motion` library to maintain consistency.
- Any UI implementation must be validated using $agent-browser. Check basic responsiveness and the main flow.
