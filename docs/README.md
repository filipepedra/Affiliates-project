# Open Bank v0 - Documentation

## Overview

A banking service built on top of Open Finance APIs to centralize user financial data including balances, transactions, credit cards, investments, and enable actions like payments.

## Key Technologies

- **Frontend**: React 18, Next.js
- **Styling**: Tailwind CSS
- **Database**: Prisma ORM
- **Authentication**: Clerk
- **State Management**: React Query (TanStack Query)
- **Form Handling**: React Hook Form with Zod validation
- **UI Components**: Shadcn (Radix UI components)
- **Monitoring**: Sentry
- **Analytics**: PostHog

## Documentation

### Architecture & Refactoring

- [`refactor-transaction.md`](../.agents/plans/refactor-transaction.md) - Complete plan and results of transaction categorization refactoring
- [`backend/categorization-architecture.md`](./backend/categorization-architecture.md) - Detailed architecture documentation for the categorization system
- [`backend/expense-splitting.md`](./backend/expense-splitting.md) - Backend design for expense splitting with groups and transaction splits
- [`backend/financial-snapshots.md`](./backend/financial-snapshots.md) - Persisted per-user financial aggregates, retention, rebuild jobs, and backfill
- [`backend/sync-open-finance-data.md`](./backend/sync-open-finance-data.md) - Open Finance sync pipeline (jobs, steps, progress, modes, consent-triggered immediate replay, and brand-scoped account + UserAccountAccess model)
- [`backend/sync-job-state-and-progress.md`](./backend/sync-job-state-and-progress.md) - SyncJob state semantics and mode transitions
- [`backend/inngest-jobs.md`](./backend/inngest-jobs.md) - Inngest categorization fanout + chunk worker flow
- [`backend/manual-transactions.md`](./backend/manual-transactions.md) - Manual transaction backend flow (validation, CRUD API, unified projection, and split eligibility)
- [`backend/posthog-error-tracking.md`](./backend/posthog-error-tracking.md) - Server-side PostHog Error Tracking rollout, comparison scope with Sentry, validation route, and Inngest verification flow
- [`backend/notifications-agent-first-adr.md`](./backend/notifications-agent-first-adr.md) - Notifications module ADR (agent-first contracts, boundaries, weekly digest runtime and candidate registry, and `InsightCandidate.tags`)
- [`backend/notifications-contact-consent.md`](./backend/notifications-contact-consent.md) - User notification contact + WhatsApp consent persistence (PR3)
- [`backend/notifications-operational-persistence.md`](./backend/notifications-operational-persistence.md) - NotificationRun/NotificationDelivery schema, dedupe, and operational status model (PR2)
- [`backend/notifications-mvp-runbook.md`](./backend/notifications-mvp-runbook.md) - Weekly notifications MVP operations, observability, trigger, scheduler, and debug runbook
- [`backend/notifications-whatsapp-delivery.md`](./backend/notifications-whatsapp-delivery.md) - Meta Cloud WhatsApp delivery adapter, template mapping, inbound webhook flow, readiness diagnostics, and normalized provider outcomes/errors
- [`backend/open-finance/open-finance-transactions.md`](./backend/open-finance/open-finance-transactions.md) - Open Finance transactions endpoint limits, windows, and quotas
- [`backend/open-finance/open-finance-tokens.md`](./backend/open-finance/open-finance-tokens.md) - Open Finance token model and flows
- [`backend/open-finance/account-identity-scope-adr.md`](./backend/open-finance/account-identity-scope-adr.md) - ADR for bank-account identity scoping by `brandId + accountId` and internal account selectors
- [`backend/open-finance/dcr-dcm-notes.md`](./backend/open-finance/dcr-dcm-notes.md) - DCR/DCM notes and ERRO_FLUXO_DCM handling
- [`backend/open-finance/consent-callback.md`](./backend/open-finance/consent-callback.md) - Consent callback parsing (FAPI fragment mode, hash scrubbing, outcome resolution, awaited best-effort sync, state-only callback key fallback)
- [`backend/open-finance/itau-callback-root-cause-spec.md`](./backend/open-finance/itau-callback-root-cause-spec.md) - Root cause analysis and fix spec for the Itaú "Falha ao concluir autorização" error (RC-1: fire-and-forget sync, RC-2: missing consentId in FAPI fragment, RC-3: Sentry diagnostics)
- [`backend/open-finance/itau-credit-card-bill-total-spec.md`](./backend/open-finance/itau-credit-card-bill-total-spec.md) - Root-cause and fix spec for Itaú credit-card bill total leaking into expenses/income (`Outros` + positive balance)

### Agent

- [`agent/README.md`](./agent/README.md) - Teller Agent basics, drawer-only multi-thread entrypoint, auth/thread metadata model, and observability boundaries
- [`agent/admin-conversations.md`](./agent/admin-conversations.md) - Admin Teller Agent conversation viewer route, access control, data scope, privacy/logging rules, API contract, and validation steps
- [`agent/tools/build-chart.md`](./agent/tools/build-chart.md) - `build_chart` presentation tool contract, chart payload validation, renderer behavior, and privacy-safe logs
- [`agent/tools/get-user-data.md`](./agent/tools/get-user-data.md) - `get_user_data` tool contract, SQL guardrails, execution model, and failure codes
- [`agent/tools/web-search.md`](./agent/tools/web-search.md) - Firecrawl MCP public-web tools, `web_search` UI label, source-link contract, env vars, and failure behavior
- [`agent/workflows/README.md`](./agent/workflows/README.md) - Current Teller Agent workflow status and the boundary between direct agent execution and future workflow docs

### Frontend

- [`frontend/components.md`](./frontend/components.md) - Shared frontend components (e.g., CategoryIcon, EmptyState) and category display/style helpers
- [`frontend/gerenciar-conta.md`](./frontend/gerenciar-conta.md) - `/gerenciar-conta` account management page, deletion flow ordering (Clerk delete → signOut → web logout intent → redirect), and post-deletion re-signup contract
- [`mobile/local-emulation-runbook.md`](./mobile/local-emulation-runbook.md) - Worktree setup runbook for emulating the iOS app locally without iteration (env files, prebuild, pod install, pinned versions, common errors)
- [`frontend/credit-card-summaries.md`](./frontend/credit-card-summaries.md) - Canonical credit-card bill and limit derivation used by `/`, `/credit-cards`, and `/admin/financas`
- [`frontend/home-financial-summary.md`](./frontend/home-financial-summary.md) - Home dashboard summary endpoint contract and period alignment with `/analysis`
- [`frontend/home-state.md`](./frontend/home-state.md) - Home primary state decision table and reconnection behavior
- [`frontend/cartoes.md`](./frontend/cartoes.md) - `/credit-cards` statement list behavior, `/cartoes` compatibility redirect, unified transaction source, admin parity, Brazil-today cutoff, and installment label fallback
- [`frontend/manual-transactions.md`](./frontend/manual-transactions.md) - Manual transactions on `/analysis` plus split add-item manual mode (`/split-group/[groupId]/items`), including confirmation flow, validation, and query refresh behavior
- [`frontend/sync-open-finance-progress-bar.md`](./frontend/sync-open-finance-progress-bar.md) - Frontend sync progress bar mapping and projection rules

### Mobile

- [`mobile/expo-webview-foundation.md`](./mobile/expo-webview-foundation.md) - Expo shell baseline for #511 (profiles, runtime guard, resilient WebView)
- [`mobile/auth-bridge.md`](./mobile/auth-bridge.md) - Bridge contract for native auth handshake (#517), dual-channel backend auth compatibility rules (#518), and Open Finance consent callback deep-link relay (#519)
- [`mobile/native-login-local-debug.md`](./mobile/native-login-local-debug.md) - Local iOS runbook to debug native login (release build, deep link checks, and log capture)
- [`mobile/privacy-manifest.md`](./mobile/privacy-manifest.md) - iOS PrivacyInfo.xcprivacy: Required Reason APIs, reason codes, exempt SDKs, NSPrivacyCollectedDataTypes decision, and maintenance guide

### Project Structure

```
src/
├── app/                    # Next.js app directory
├── components/             # UI components
├── hooks/                  # Custom React hooks
├── lib/                    # Utility functions and helpers
│   ├── serializers/        # Data serialization
│   └── transactions/       # Transaction-related utilities
│       └── categorization/ # Transaction categorization modules
├── open-finance/           # Open Finance API integration
└── contexts/               # React contexts
```

## Transaction Categorization System

The project includes a sophisticated transaction categorization system that was recently refactored for better modularity and reusability.

### Quick Start

```typescript
// Credit Card Categorization
import { creditCardTransactionCategorization } from "@/lib/transactions/categorization/credit-card-transaction-categorization";

const result = await creditCardTransactionCategorization(
  transactionName,
  amount,
  date,
  mcc,
  creditDebitType
);

// Account Categorization
import {
  accountIdentifier,
  accountClassifier,
} from "@/lib/transactions/categorization/account-transaction-categorization";

const identifier = await accountIdentifier(
  description,
  amount,
  date,
  creditDebitType
);
const classifier = await accountClassifier(identifier.summary, creditDebitType);
```

### Available Modules

- **Credit Card**: `credit-card-transaction-categorization.ts`
- **Account**: `account-transaction-categorization.ts`
- **Utilities**: `utils.ts`
- **LLM Interface**: `llm-caller.ts`

## Development

### Setup

1. Install dependencies: `npm install`
2. Set up environment variables in `.env.local`
3. Run database migrations: `npx prisma migrate dev`
4. Start Next.js development server: `npm run dev`
5. Start Mastra Studio when working on the Teller Agent: `npm run mastra`

### Key Environment Variables

- `GOOGLE_API_KEY` - Required for the shared Google LLM integrations
- `GOOGLE_GENERATIVE_AI_API_KEY` - Required for Teller Agent Mastra Google models
- `ANTHROPIC_API_KEY` - Required when the Teller Agent uses Anthropic models
- `TELLER_AGENT_MODEL` - Optional explicit model override for the Teller Agent; the recommended Anthropic value is `anthropic/claude-opus-4-7`
- Database connection strings
- Clerk authentication keys
- Sentry DSN

## Features

### Current

- ✅ Transaction categorization (credit cards & accounts)
- ✅ Admin interface for testing categorization
- ✅ Open Finance API integration
- ✅ User authentication
- ✅ Data serialization and management

### In Development

- 🔄 Integration with cron jobs and sync scripts
- 🔄 Production deployment of categorization modules

## Contributing

When working with the categorization system:

1. Follow the architecture documented in `backend/categorization-architecture.md`
2. Maintain the separation between client and server-side code
3. Use the universal `callLLM()` function for LLM interactions
4. Keep categorization logic in the appropriate module files

## Support

For questions about the categorization system or architecture, refer to:

- [`backend/categorization-architecture.md`](./backend/categorization-architecture.md)
- [`refactor-transaction.md`](../.agents/plans/refactor-transaction.md)
