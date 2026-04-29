# Notifications Module ADR (Agent-First Contracts and Boundaries)

## Title

Agent-First Notifications Module Contracts and Adapter Boundaries

## Status

Proposed

## Date

2026-02-23

## Context

The product needs a notifications module that can become an insight surface for income, expenses, investments, and financial products.

The first MVP notification is a weekly digest, but the architecture must remain generic and reusable so weekly digest is only one instance of a broader notification system.

The module is intentionally agent-first: notification structure should not be hardcoded to a single fixed template flow, and future insight generation/ranking/rendering may be deterministic, AI-driven, or hybrid.

A key risk is business logic leaking into adapters such as Inngest jobs, API routes, UI preview endpoints/screens, or WhatsApp delivery code. That would create coupling, duplicate rules, and make multi-channel expansion harder.

## Decision

We establish an adapter-agnostic notifications core contract surface in `src/lib/notifications/*` before implementing the pipeline.

The core pipeline is defined as a domain-first flow and intentionally stays open on internal execution details/order so future implementations can evolve without breaking adapters.

Adapters (Inngest, API preview, admin tools, future delivery adapters) must build `NotificationRunInput`, call the engine/core, and handle transport/IO concerns only.

`NotificationPayload` is channel-agnostic. WhatsApp-specific formatting, template identifiers, and delivery semantics must remain in adapter/rendering layers outside the notifications core.

The core returns `NotificationPayload[]` even for the weekly digest MVP (which is expected to send at most one payload) to preserve generic multi-notification support.

`NotificationSnapshot` is aggregated-only and normalized for domain consumption. Raw transaction payloads are excluded from the snapshot contract.

Explainability is mandatory in `InsightCandidate` via reasoning summary plus evidence references to snapshot aggregates.

Runtime validation now belongs at module boundaries. The canonical composer validates structured LLM output plus post-schema safety checks before returning `NotificationPayload[]`, while adapters keep validating their own entry/exit points (API/Inngest/provider calls).

## Candidate Generator Core (Issue #289)

The headless candidate generation layer lives in `src/lib/notifications/candidates` and is deterministic-first for the MVP.

- Canonical `notificationKind` for weekly flow is `weekly_digest`.
- Candidate generation is orchestrated by a fixed-order registry (`generateInsightCandidates`) so adapters do not contain generation rules.
- `weekly_digest` generator consumes `NotificationRunInput` (for user identity and period key) plus `NotificationSnapshot` aggregates, and produces exactly one `InsightCandidate` per run that may be ineligible when signals are insufficient.
- `InsightCandidate` includes `tags: string[]` for taxonomy/routing evolution while keeping explainability in `reasoningSummary` and `evidence`.

## Phone Resolution Capability (PR298)

`resolve-user-phone` is a headless notifications capability under `src/lib/notifications/phone-resolver`.

- Input: `clerkUserId`, persisted fallback phone, and current opt-in fact.
- Dependency boundary: reads Clerk through `ClerkPhoneSourcePort` (adapter), while normalization/selection stays in core.
- Output: structured resolution (`phoneE164`, `status`, `source`, `reasons[]`, `consentState`) for downstream policy modules.

This keeps eligibility decisions out of adapters. Adapters can enrich candidates, but final resolution behavior remains in reusable core logic.

## Weekly Digest Policy Capability (Issue #290)

`evaluate-whatsapp-weekly-digest-policy` is the first concrete eligibility policy in the notifications core.

- Current concrete path: `notificationKind = "weekly_digest"` and `channel = WHATSAPP`
- Inputs combine `NotificationRunInput`, `NotificationSnapshot`, and `resolve-user-phone` output
- Read-only delivery history stays behind `NotificationPolicyHistoryPort`; database access remains in thin adapters
- Runtime dedupe and suppression use `NotificationDelivery` as the source of truth
  - Exact-period dedupe checks the same `periodKey`
  - Same-window suppression checks blocking `QUEUED`/`SENT` rows in the active run window

This preserves the agent-first boundary: adapters decide when to call the policy, but the policy owns the reusable business rules.

## Canonical Composer Layer (Issue #292)

`src/lib/notifications/composer` is the canonical content-composition layer for the current MVP.

- It implements the existing `NotificationPayloadRendererPort` batch contract without renaming the public port.
- Input stays runtime-owned: `NotificationRunInput`, `NotificationSnapshot`, and `selectedCandidates`.
- Output stays channel-agnostic: canonical `NotificationPayload[]` in `pt-BR`, ready for WhatsApp, Telegram, push, or email adapters.
- Composition may use AI, but it must validate structured output, reject unsupported numbers or channel instructions, and fall back to deterministic templates built from the same normalized facts object.
- Deterministic fallback copy should use canonical `pt-BR` templates and must not leak free-form reasoning text.
- Dedupe semantics, eligibility, scheduling, and provider delivery remain outside this layer.

Weekly digest candidate quality gate:

- No-signal suppression is conservative: only meaningful weekly signals should produce an eligible candidate; otherwise the runtime should skip with canonical suppression reasons (for example, `no_meaningful_weekly_signal`).

## Runtime Orchestrator Layer (Issue #291)

`src/lib/notifications/orchestrators` is the runtime composition layer for the current weekly flow.

- `runWeeklyDigestForUser(...)` is the canonical adapter entrypoint for manual triggers, scheduler adapters, and future admin tools
- It composes snapshot building, candidate generation, phone resolution, policy evaluation, canonical payload composition, and run or delivery persistence through injected ports
- Adapters should call this layer directly instead of re-implementing runtime sequencing, dedupe, or skip logic

## Scheduler Control Plane Layer (Issue #295)

`src/inngest/functions/weekly-digest-scheduler.ts` is a control-plane adapter for recurring execution.

- It owns only scheduling, audience selection, deterministic runtime input creation, and operational retry or concurrency orchestration
- The scheduler audience path is a persisted-signal prefilter: it selects users from `User` using stored opt-in/contact signals plus Clerk-backed candidates, materializes a valid Clerk phone into `User.phone` when needed, auto-enables `weekly_digest` only when no prior explicit WhatsApp `OPT_OUT` exists, and still leaves the runtime policy as the final eligibility gate
- It must not duplicate policy, candidate, composer, or delivery business logic from the notifications core
- Weekly schedule decision is fixed for MVP: Monday 01:00 (`America/Sao_Paulo`)
- Runtime period decision is fixed for MVP: last closed Monday-Sunday (`America/Sao_Paulo`) with canonical `periodKey` for idempotency and history checks
- Scheduler registration is enabled by default and only disabled with `INNGEST_DISABLE_WEEKLY_DIGEST=true`
- Outside production, the scheduler uses simulated sending for safe validation and cost control while still persisting normal runtime outcomes (`SENT/SKIPPED/FAILED`)

## Manual Trigger Control Plane (Issue #294)

`POST /api/admin/notifications/weekly-digest/trigger` is the first admin control-plane adapter for weekly digest runtime.

- Authorization and input validation stay in the route adapter (`requireAdmin`, payload selector checks).
- The route builds `NotificationRunInput` and idempotency keys, then delegates runtime execution to a control-plane wiring module that only composes dependencies and calls `runWeeklyDigestForUser(...)`.
- Response serialization is sanitized by default: operational metadata, statuses, IDs, and counts only.
- Raw snapshot data, financial details, payload text, provider raw bodies, destination phone, secrets, and tokens are excluded from the API response.

### Dedupe Isolation Rule (Alternative B)

- `canonicalPeriodKey` represents the selected canonical week.
- Live mode uses `runtimePeriodKey = canonicalPeriodKey`.
- Dry run uses `runtimePeriodKey = ${canonicalPeriodKey}:dryrun:${runId}`.

This keeps dry runs observable in persistence without consuming live dedupe capacity for the same canonical week.

## Operational Observability Boundary (Issue #296)

The MVP now treats runtime, manual trigger, scheduler, settings, and delivery as one operable system with explicit boundaries.

- The core runtime emits the canonical stage vocabulary for weekly digest execution.
- Manual trigger and scheduler must reuse the same stage names in logs, Sentry tags, and coarse-grained analytics where those stages apply.
- Operational telemetry is descriptive only. It must never become the source of truth for eligibility, dedupe, or delivery state.
- User correlation in operational telemetry uses opaque references only.

Canonical Sentry tags for the MVP:

- `feature=notifications-weekly-digest`
- `component=runtime|manual-trigger|scheduler|composer|delivery-adapter`
- `stage=<canonical stage>`
- `notification_kind=weekly_digest`
- `delivery_mode=real|simulated` when applicable

Canonical weekly digest stages:

- runtime: `create_run`, `build_snapshot`, `generate_candidates`, `skip_no_signal`, `resolve_phone`, `evaluate_policy`, `skip_policy_blocked`, `create_pending_delivery`, `render_payloads`, `skip_dry_run`, `send_delivery`, `mark_delivery_skipped`, `mark_delivery_queued`, `mark_delivery_sent`, `mark_delivery_failed`, `mark_run_completed`, `mark_run_failed`
- scheduler: `batch_started`, `audience_selected`, `audience_prefiltered`, `materialize_phone`, `batch_completed`, `batch_failed`, `user_started`, `user_attempt_started`, `user_attempt_outcome`, `user_attempt_failed`, `user_terminal_failure`
- manual trigger: `manual_trigger`

Server-side PostHog is intentionally coarse-grained and non-blocking. The MVP emits lifecycle events for manual trigger, scheduler, and runtime outcome recording, using only safe operational properties such as mode, stage, outcome, delivery mode, counters, and normalized error classes.

## WhatsApp Delivery Adapter (Issue #293)

`src/lib/notifications/delivery/whatsapp` is the first concrete transport adapter for the notifications module.

- The Meta Cloud adapter consumes canonical `NotificationPayload[]` and translates it into a single Meta template request
- It is transport-only: it does not choose eligibility, compose new copy, or write to Prisma directly
- The adapter returns normalized delivery outcomes (`queued` or `sent`) and throws typed `NotificationDeliverySendError` instances for expected provider rejections
- `runWeeklyDigestForUser(...)` remains the owner of `NotificationRun` and `NotificationDelivery` persistence, including attempt counts, `FAILED` transitions, and provider metadata storage
- The current MVP maps accepted Meta sends to `QUEUED`; webhook-driven reconciliation to `SENT` is intentionally deferred

## Consequences

Short-term: more upfront design work and no user-visible notification delivery yet.

Medium-term: weekly digest MVP implementation can move faster with less adapter coupling because contracts and boundaries are fixed in advance.

Long-term: easier expansion to investments/financial products, alternate ranking/generation strategies, and multi-channel delivery using the same core payload model.

## Boundary Rules

Allowed in adapters (`Inngest`, API route, UI preview, WhatsApp adapter):

- Build `NotificationRunInput` (including explicit period boundaries and idempotency fields)
- Call the notifications engine/core (`runWeeklyDigestForUser(...)` for the current weekly path)
- Handle transport, retries, scheduling, preview IO, and delivery IO
- Send via thin delivery adapters; run/delivery persistence stays behind repository ports in the core runtime
- Format canonical payloads into provider envelopes and normalize provider response classes without persisting directly

Prohibited in adapters:

- Ranking or selection logic
- Eligibility or suppression decisions
- Insight generation heuristics/prompts/business rules
- Payload content business rules (except channel formatting/adaptation)
- Direct writes to `NotificationRun` or `NotificationDelivery`

## Observability (Future Implementation Intent)

Sentry should capture unexpected failures by stage (snapshot build, insight generation, selection/rendering validation, delivery adapter), with non-PII context such as run/stage/trigger/notification kind and opaque user identifiers. Do not include raw Open Finance payloads or detailed transaction descriptions.

Internal logs should record operational flow in English (run started/finished/skipped, candidate counts, selected candidate count, fallback reason codes, composed payload count, dedupe/idempotency skip reasons) using aggregate counts/keys/flags only, without PII or sensitive raw financial details.

## Examples

### Example A: Weekly Digest Candidate (Balanced Week)

```ts
const runInput = {
  userId: "user_123",
  trigger: "scheduled",
  dryRun: false,
  maxNotifications: 1,
  period: {
    kind: "calendar_week",
    startAt: "2026-02-16T00:00:00-03:00",
    endAt: "2026-02-22T23:59:59-03:00",
    weekDefinition: "monday_to_sunday",
    label: "16-22 fev 2026",
  },
  idempotency: {
    runId: "run_abc",
    idempotencyKey: "notif:user_123:weekly:2026-W08",
    periodKey: "2026-W08",
  },
};

const snapshotExcerpt = {
  income: {
    status: "available",
    summaryMetrics: [
      {
        key: "total_income",
        label: "Receitas",
        unit: "currency_cents",
        value: 420000,
      },
    ],
  },
  expenses: {
    status: "available",
    summaryMetrics: [
      {
        key: "total_expenses",
        label: "Despesas",
        unit: "currency_cents",
        value: 401500,
      },
    ],
  },
};

const candidate = {
  id: "cand_balanced_week",
  notificationKind: "weekly_digest",
  theme: "cashflow",
  score: { relevance: 0.84, confidence: 0.88, priority: 0.7, total: 0.81 },
  priority: 70,
  confidence: 0.88,
  eligible: true,
  reasoningSummary:
    "Week closed with near-balanced cashflow and no strong negative anomaly.",
  evidence: [
    {
      sectionKey: "expenses",
      metricKey: "total_expenses",
      statement:
        "Expenses remained slightly below income for the selected week.",
      comparisonBasis: "income_vs_expenses_same_period",
    },
  ],
  contentBrief: {
    headlineAngle: "balanced_week_cashflow",
    keyFacts: ["income 420000", "expenses 401500"],
    suggestedHighlights: [
      {
        text: "Seu saldo semanal ficou positivo, com despesas próximas das receitas.",
      },
    ],
  },
};

const payload = {
  id: "payload_weekly_w08",
  notificationKind: "weekly_digest",
  period: runInput.period,
  content: {
    title: "Resumo da sua semana",
    summary:
      "Suas despesas ficaram próximas das receitas, com saldo semanal positivo.",
    highlights: [{ text: "Receitas: R$ 4.200,00 | Despesas: R$ 4.015,00" }],
    locale: "pt-BR",
  },
  metadata: {
    priority: 70,
    candidateId: "cand_balanced_week",
    dedupeKey: "weekly_digest:whatsapp:user_123:2026-W08",
    idempotencyKey: "notif:user_123:weekly:2026-W08",
  },
};
```

### Example B: Weekly Digest Candidate (Expense-Heavy Week)

```ts
const runContext = {
  period: {
    kind: "calendar_week",
    startAt: "2026-02-23T00:00:00-03:00",
    endAt: "2026-03-01T23:59:59-03:00",
    weekDefinition: "monday_to_sunday",
  },
  idempotency: {
    runId: "run_def",
    idempotencyKey: "notif:user_123:weekly:2026-W09",
    periodKey: "2026-W09",
  },
};

const snapshotExcerpt = {
  expenses: {
    status: "available",
    summaryMetrics: [
      {
        key: "total_expenses",
        label: "Despesas",
        unit: "currency_cents",
        value: 615000,
        previousValue: 410000,
        delta: 205000,
        deltaPercent: 0.5,
      },
    ],
    breakdowns: [
      {
        key: "expense_categories",
        label: "Categorias",
        items: [
          {
            key: "food",
            label: "Restaurantes e bares",
            amount: 185000,
            share: 0.3,
            rank: 1,
          },
        ],
      },
    ],
  },
};

const candidate = {
  id: "cand_expense_heavy",
  notificationKind: "weekly_digest",
  theme: "expenses",
  score: {
    relevance: 0.95,
    novelty: 0.6,
    confidence: 0.91,
    priority: 0.93,
    total: 0.9,
  },
  priority: 93,
  confidence: 0.91,
  eligible: true,
  reasoningSummary:
    "Expenses rose materially versus the previous week, driven by a single leading category.",
  evidence: [
    {
      sectionKey: "expenses",
      metricKey: "total_expenses",
      statement: "Total expenses increased 50% versus previous week.",
      comparisonBasis: "previous_week",
    },
    {
      sectionKey: "expenses",
      breakdownKey: "expense_categories",
      breakdownItemKey: "food",
      statement: "Food was the largest expense category this week.",
    },
  ],
};

const payload = {
  id: "payload_weekly_w09",
  notificationKind: "weekly_digest",
  period: runContext.period,
  content: {
    title: "Resumo semanal: atenção aos gastos",
    summary:
      "Seus gastos subiram em relação à semana anterior, com maior peso em Restaurantes e bares.",
    highlights: [
      { text: "Despesas totais: R$ 6.150,00 (+50% vs semana anterior)" },
      { text: "Maior categoria: Restaurantes e bares" },
    ],
    cta: { label: "Ver detalhes", actionKey: "open_weekly_breakdown" },
    locale: "pt-BR",
  },
  metadata: {
    priority: 93,
    candidateId: "cand_expense_heavy",
    dedupeKey: "weekly_digest:whatsapp:user_123:2026-W09",
    idempotencyKey: "notif:user_123:weekly:2026-W09",
    tags: ["weekly_digest", "expenses"],
  },
};
```

### Example C: Future Product Insight (Non-MVP Placeholder)

```ts
const runContext = {
  period: {
    kind: "calendar_week",
    startAt: "2026-02-22T00:00:00-03:00",
    endAt: "2026-02-28T23:59:59-03:00",
  },
  idempotency: {
    runId: "run_xyz",
    idempotencyKey: "notif:user_123:weekly:2026-W09",
    periodKey: "2026-W09",
  },
};

const snapshotExcerpt = {
  financialProducts: {
    status: "available",
    summaryMetrics: [
      {
        key: "active_products",
        label: "Produtos ativos",
        unit: "count",
        value: 3,
      },
    ],
    breakdowns: [
      {
        key: "product_families",
        label: "Famílias",
        items: [{ key: "credit_card", label: "Cartão", count: 2, rank: 1 }],
      },
    ],
  },
};

const candidate = {
  id: "cand_product_opportunity",
  notificationKind: "product_insight",
  theme: "financial_product",
  score: { relevance: 0.7, confidence: 0.65, priority: 0.62, total: 0.66 },
  priority: 62,
  confidence: 0.65,
  eligible: true,
  reasoningSummary:
    "Generic contracts support a future product insight without changing adapter input/output shapes.",
  evidence: [
    {
      sectionKey: "financialProducts",
      metricKey: "active_products",
      statement:
        "User has multiple active financial products aggregated in snapshot.",
    },
  ],
  contentBrief: {
    headlineAngle: "product_portfolio_overview",
    keyFacts: ["active_products 3"],
    suggestedHighlights: [
      { text: "Você tem 3 produtos financeiros ativos acompanhados no app." },
    ],
  },
};

const payload = {
  id: "payload_product_insight_001",
  notificationKind: "product_insight",
  period: runContext.period,
  content: {
    title: "Visão de produtos financeiros",
    summary:
      "Seu portfólio de produtos pode gerar novos insights nas próximas versões.",
    highlights: [{ text: "3 produtos ativos detectados na visão agregada." }],
    locale: "pt-BR",
  },
  metadata: {
    priority: 62,
    candidateId: "cand_product_opportunity",
    dedupeKey: "product_insight:user_123:2026-W09",
    idempotencyKey: "notif:user_123:weekly:2026-W09",
  },
};
```

## Future Evolution (Non-Binding)

Likely follow-up PRs:

- PR2: core engine skeleton + deterministic weekly digest path (no delivery)
- PR3: Inngest adapter + preview API + WhatsApp adapter shell
- PR4: runtime schemas (`zod`) for boundaries and LLM outputs
