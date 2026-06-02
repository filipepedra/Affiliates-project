## Overview

This document is the entrypoint for the Teller Agent documentation in this repository. The current implementation is a Mastra-based authenticated chat agent that answers questions in Brazilian Portuguese, uses a narrow SQL read tool to retrieve user-scoped financial data, and uses Firecrawl MCP for public-web research. The supported product entrypoint is the Teller drawer on the authenticated app shell. Direct visits to `/teller-agent` are not supported and should fall through to the normal Next.js 404. Use this page to understand the high-level shape first, then drill into `tools/` and `workflows/` for focused details.

## Diagram

```mermaid
flowchart TD
  A["Authenticated Teller drawer"] --> B["AgentChatPage"]
  B --> E["POST /api/teller-agent/threads/resolve (drawer)"]
  E --> G["May create active thread if missing/stale"]
  G --> I["Return thread plus recalled messages"]
  I --> J{"History exists?"}
  J -- "yes" --> K["Render recalled messages"]
  J -- "no" --> L["POST /api/teller-agent/bootstrap { threadId }"]
  L --> M["requireUser() + RequestContext"]
  M --> M1["Recall #1 before generate"]
  M1 --> M2{"History exists?"}
  M2 -- "yes" --> M3["Return existing history"]
  M2 -- "no" --> N["tellerAgent.generate(..., toolChoice: none)"]
  N --> N1["Recall #2 before persist"]
  N1 --> N2{"History exists?"}
  N2 -- "yes" --> N3["Return reconciled race winner"]
  N2 -- "no" --> O["Persist deterministic assistant greeting in Mastra storage"]
  O --> P["Recall #3 persisted thread state"]
  P --> U{"Bootstrap message exists?"}
  U -- "yes" --> V["Return recalled thread as UI messages"]
  U -- "no" --> W["Report unresolved persistence failure"]
  K --> Q["Shared AgentChatPage state"]
  M3 --> Q
  N3 --> Q
  V --> Q
  N --> R["No get_user_data tool calls during bootstrap"]
  O --> S[("PostgreSQL")]
  E --> T["Sentry route exception boundary"]
  L --> T
  W --> T
  B --> X["POST /api/teller-agent { threadId }"]
  X --> Y["requireUser() + RequestContext"]
  Y --> Z["tellerAgent"]
  Z --> ZA["get_user_data tool"]
  ZA --> S
  Z --> ZB["Firecrawl public-web tools"]
  Z --> ZC["build_chart tool"]
  ZC --> ZD["tool-build_chart payload"]
  ZD --> ZE["AgentChatPage chart card"]
  Z --> ZF["Mastra memory"]
  X --> T
```

## Runtime Surface

- `src/mastra/agents/teller-agent.ts` defines the Teller Agent instructions, model, tool wiring, and schema guidance.
- `src/mastra/tools/get-user-data.ts` provides the private authenticated financial-data tool.
- `src/mastra/tools/web-search.ts` provides the Firecrawl MCP public-web research tools, surfaced in the UI as `web_search`.
- `src/mastra/tools/build-chart.ts` provides the chart presentation tool that validates and returns chart payloads after data is available.
- `src/mastra/tools/suggest-purchase-link.ts` provides the affiliate link tool that returns Amazon Brasil and Mercado Livre search URLs when the user expresses a clear purchase intent.
- `src/app/api/r/[linkId]/route.ts` is the affiliate redirect endpoint that records the click, appends the SubID, and 302-forwards to the final affiliate URL.
- `src/app/api/teller-agent/route.ts` handles authenticated chat streaming and read-only user-scoped memory recall.
- `src/app/api/teller-agent/bootstrap/route.ts` handles the one-time assistant-first bootstrap for an empty authenticated thread.
- `src/app/api/teller-agent/threads/*` handles thread resolve, list, create, and select using Mastra thread metadata.
- `src/components/agent-chat-page.tsx` is the drawer-embedded chat surface.
- `src/components/teller-button.tsx` is the user-facing entrypoint and lazy-mounts the drawer-embedded Teller Agent UI only after the drawer is first opened; after that first mount, the chat surface stays mounted across close/reopen cycles to preserve local chat state.
- `src/components/ai-elements/use-streamdown-plugins.ts` lazy-loads the Mermaid Streamdown plugin only when message or reasoning content contains a Mermaid fence, while sharing the cached import across both renderers.
- `next.config.mjs` aliases `vscode-languageserver-types` to its ESM entrypoint because the Streamdown Mermaid stack expects ESM resolution; keep this alias when upgrading the chart/markdown dependencies unless the upstream package no longer needs it.
- `src/mastra/index.ts` registers `tellerAgent` in the Mastra runtime.
- `src/mastra/storage.ts` creates the shared Postgres-backed Mastra storage singleton.

## Shared Composer

`AgentChatPage` owns the Teller-specific composer for the authenticated floating Teller drawer in the app shell. The composer keeps the same chat transport and submit path to `/api/teller-agent`. Drawer-open hydration is optimized through thread resolve, which returns both the active thread and its recalled messages when available, avoiding a second client request for the common existing-history path.

### Thread Lifecycle, Hydration, And Bootstrap

`AgentChatPage` is multi-thread aware. It keeps the Mastra `resource` stable as `teller-agent-chat:<local-user-id>` and sends an explicit `threadId` for every hydrate, bootstrap, and chat request. Thread lifecycle state lives in Mastra thread metadata, not in a Teller-owned Prisma table.

The drawer sequence is:

1. `POST /api/teller-agent/threads/resolve` with `entrypoint: "drawer"` validates the user, resolves the active thread, and returns recalled messages for that thread.
2. If no active thread exists, or the active thread is stale, drawer resolve creates a new active thread without a persisted title so Mastra can auto-generate one after the first user message. Until then, the UI displays `Nova conversa` as a fallback.
3. The drawer renders the `messages` returned by resolve. `GET /api/teller-agent?threadId=<id>` remains available for explicit thread switches, history selection, and stream rehydration.
4. If the resolved or hydrated thread is empty, the UI calls `POST /api/teller-agent/bootstrap` with the same `threadId`.
5. Bootstrap generates one short PT-BR assistant greeting without tools, persists only that assistant message, recalls the thread after persistence, and returns the recalled thread.

The important contract split is:

- `GET /api/teller-agent?threadId=<id>` stays side-effect free and never creates messages.
- `POST /api/teller-agent/bootstrap` is the only route allowed to create the automatic first assistant message.
- `POST /api/teller-agent` requires a validated `threadId` and remains the normal user-driven chat stream after the conversation starts.
- `GET /api/teller-agent/threads` lists the authenticated user's threads for the drawer history view.
- `POST /api/teller-agent/threads` creates a manual active thread without a persisted title; the UI shows `Nova conversa` until Mastra generates a title.
- `POST /api/teller-agent/threads/[threadId]/select` validates ownership and makes that thread active.

Bootstrap failures are intentionally non-blocking: the UI leaves the thread empty and keeps the composer active so the user can send the first manual message.

### Neutral State

With an empty input, the composer shows:

- a leading `+` button that opens the quick-action menu,
- a capsule-style text field with the placeholder `Fale com a Teller`,
- an inert microphone button on the trailing side.

The quick-action menu is a controlled popover anchored to the composer. It renders as a larger Teller-styled card with a scrollable list of options, top and bottom edge-fade affordances, and no business-action side effects in the current version.

### Typing State

As soon as the user starts typing:

- the `+` trigger collapses away,
- the text field expands into that space,
- the composer grows with the text until a 9-line cap, then the textarea itself scrolls,
- the microphone swaps into the submit button,
- sending still posts the current message through the existing `useChat` flow and clears the input back to the neutral state.

Selecting a quick action only fills the input with that option title and focuses the field; it never auto-submits or bypasses the normal chat send path.

## Core Behavior

The agent is designed to answer in PT-BR and avoid inventing facts. For any private, authenticated, or database-backed answer, it must call `get_user_data` and filter by the authenticated user through the required `{{current_user_id}}` placeholder. For private financial-analysis questions, the prompt follows the canonical `/analysis` parity guidance in [`tools/get-user-data.md`](./tools/get-user-data.md#financial-analysis-parity-with-analysis), including custom month periods from `getCustomMonthPeriods` in `src/lib/transactions/date-utils.ts`. Those parity rules are instructional only: they do not change SQL validation, database permissions, helper functions, views, or the `get_user_data` input/output contract. For public/current web facts, the agent can use the Firecrawl tools and must include source links near supported claims. The chat route does not filter Mastra `activeTools`; all registered Teller Agent tools are available each turn, and tool choice is controlled by the system prompt, tool descriptions, and conversation context. The instructions intentionally expose only a curated schema surface rather than the full Prisma schema, keeping the private data tool contract narrow and easier to reason about.

## Model Configuration

The Teller Agent model is selected by `TELLER_AGENT_MODEL` in the server environment. The default and recommended Anthropic configuration is `anthropic/claude-opus-4-7` with `ANTHROPIC_API_KEY` set. The chat stream uses Anthropic adaptive thinking with `effort: "high"` for SQL planning, tool selection, and financial summarization when needed. The static system-instruction block is emitted as a separate Mastra system message with Anthropic `cacheControl: { type: "ephemeral" }`; the request-specific `authChannel` context remains in a small uncached system message. Bootstrap greeting generation uses the same adaptive-thinking compatibility path with `effort: "low"`, avoiding Mastra's default `temperature: 0` request field that Claude Opus 4.7 rejects when thinking is disabled.

## Streaming UI Roles

The shared Teller Agent UI separates three streaming surfaces by source of truth:

- `Pensando` is a temporary client-side progress block rendered by `src/components/teller-agent-streaming-indicator.tsx` with Framer Motion `AnimatePresence` around `Shimmer`. It appears after a 700 ms idle delay, clears on ready/error terminal states, and only shows friendly progress labels derived from current chat state. It is not raw model reasoning, and terminal tool labels remain locked for 1000 ms while generation is active.
- The current event-derived `Pensando` labels are scoped to the active generation: idle streaming shows `Pensando`; `tool-get_user_data` maps input states to `Consultando seus dados financeiros`, successful output to `Dados financeiros carregados`, and output errors or denied execution to `Não consegui consultar seus dados financeiros`; `tool-web_search` and Firecrawl tool parts (`tool-firecrawl_search`, `tool-firecrawl_scrape`, `tool-firecrawl_extract`) map input states to `Buscando informações na internet`, successful output to `Resultados da internet carregados`, and output errors or denied execution to `Não consegui buscar na internet`.
- Real `tool-*` message parts are rendered with AI Elements `Tool`, preserving actual streamed tool status and output.
- Real non-empty provider reasoning parts can be rendered with AI Elements `Reasoning` if present in stored or streamed messages, but `/api/teller-agent` does not opt in to forwarding raw provider reasoning to the browser by default. Empty reasoning parts are ignored.

When a visualization helps, the agent may call `build_chart` after the data is already available. `build_chart` is presentation-only: it validates a single provider-safe discriminated-union chart payload for cartesian (`line`, `bar`, `stackedBar`, `area`, `stackedArea`), composition (`donut`), or progress (`radial`) charts, returns it as a persisted `tool-build_chart` part, and never queries the database. `AgentChatPage` validates that persisted output client-side and renders the same chart card in the drawer; invalid or legacy dynamic-row outputs keep using the generic tool renderer. Period switching, series visibility, and donut slice visibility are local UI controls over the preloaded payload, so toggling them does not send a new chat message or hit the API.

## Current System Prompt

The current Teller Agent prompt is generated by `src/mastra/agents/teller-agent.ts`. Treat this section as a structural snapshot, not the canonical source for the detailed financial-analysis rules. The canonical parity guidance is [`tools/get-user-data.md`](./tools/get-user-data.md#financial-analysis-parity-with-analysis), and the runtime source remains the agent file.

Runtime prompt structure:

- Static cacheable system message: persona, safety rules, private `get_user_data` vs public Firecrawl routing, SQL conventions, `/analysis` parity guidance, and the curated schema guide. This message carries Anthropic `cacheControl: { type: "ephemeral" }` via Mastra message-level `providerOptions`.
- Dynamic uncached system message: request context currently limited to `authChannel`.
- Chart presentation guidance inside the static message: use `build_chart` only after data is already available from `get_user_data`, include PT-BR textual explanation with the chart, choose `line` for precise time trends, `area` for time trends with volume emphasis, `stackedArea` for composition changing over time, `bar` for rankings or point comparisons, `stackedBar` for discrete composition by period, `donut` for selected-period composition, and `radial` for progress against a budget, limit, or goal; generate at most one chart per response, and fall back to text-only when the data is weak, ambiguous, incomplete, or not useful as a visualization.

The curated schema guide intentionally lists only useful tables/columns instead of the full Prisma schema. Its `UnifiedTransactions` entry includes the fields needed by the parity rules (`brazilianAmount`, `sameHolder`, bill/investment flags, and split/settlement relation hints), while `User` is limited to `id` and `monthStartDay` for custom-month calculations.

## Auth and Memory

The Teller Agent routes call `requireUser()` before any agent execution. When authentication succeeds, the route builds a Mastra `RequestContext` with `userId`, `clerkUserId`, and `authChannel`, then scopes memory to:

- `resource = teller-agent-chat:<local-user-id>`
- explicit user-owned `threadId`

This prevents one authenticated user's conversation history from leaking into another user's recall path. The memory is durable in the same PostgreSQL database configured by `DATABASE_URL`, using Mastra-managed tables in the default `public` schema rather than a local `mastra.db` file.

The original fixed thread id, `teller-agent:<local-user-id>`, is preserved as the user's legacy historical thread. On first thread resolve, the runtime migrates its metadata with `origin: "legacy"` and `legacyMigrated: true` rather than moving messages into a new table or discarding history.

Thread metadata currently uses:

- `active`: whether this is the selected thread for the user resource.
- `lastUserMessageAt`: last accepted user chat message timestamp. This drives the 24h expiry window.
- `selectedAt`: last explicit selection timestamp.
- `origin`: `legacy`, `drawer`, or `manual`.
- `legacyMigrated`: marker for the fixed historical thread.

Bootstrap assistant messages do not update `lastUserMessageAt`, so assistant-only empty threads do not extend the 24h reuse window. For empty-thread bootstrap, the route first recalls history, skips generation if anything already exists, then calls `agent.generate()` with shared Teller Agent provider options and read-only memory options before persisting a deterministic assistant message id directly through Mastra storage. The installed `@mastra/pg` storage contract keeps `mastra_messages.id` as the primary key and `saveMessages()` writes through `INSERT ... ON CONFLICT (id) DO UPDATE`, so concurrent bootstrap saves converge to one row for the deterministic bootstrap id. After `saveMessages()`, the route recalls the thread again and returns that recalled persisted state; if recall cannot find the deterministic bootstrap message after a successful save, the route treats it as an unresolved persistence failure. When the local user record has a name, the bootstrap prompt includes the first name so the initial greeting can address the person directly. That keeps the first greeting idempotent across retries, remounts, and concurrent bootstrap attempts without storing a fake `user` message or adding a Teller-owned lock table.

## Observability

Mastra observability is the primary execution trace for runs, model calls, and tool activity, including the real `get_user_data` and `firecrawl_*` tool names. Sentry and PostHog stay intentionally thin at the route boundary, while Firecrawl operational failures are captured as server exceptions from the tool wrapper. Internal logs stay privacy-safe by avoiding raw SQL text, secrets, raw Firecrawl payloads, and detailed financial payloads.

Bootstrap route logs use these event names:

- `bootstrap_skipped_existing_history`: bootstrap found existing thread history before generation.
- `bootstrap_race_reconciled`: bootstrap reconciled to an existing or changed persisted greeting during a race.
- `bootstrap_created`: bootstrap persisted and recalled the deterministic greeting.
- `bootstrap_duplicate_unresolved`: bootstrap saved but could not recall the deterministic message and returns a safe 500.
- `bootstrap_failed`: unexpected bootstrap route failure captured through the server exception path.

## Related Docs

- [`tools/build-chart.md`](./tools/build-chart.md) explains the chart presentation tool, payload contract, rendering behavior, and privacy-safe logging.
- [`tools/get-user-data.md`](./tools/get-user-data.md) explains the SQL tool contract, guardrails, execution path, and failure modes.
- [`tools/suggest-purchase-link.md`](./tools/suggest-purchase-link.md) explains the affiliate link tool, deny-list, click tracking via `/r/[linkId]`, attribution storage, and known TBDs.
- [`tools/web-search.md`](./tools/web-search.md) explains the Firecrawl MCP public-web tools, the `web_search` UI label, source-link contract, env vars, and failure behavior.
- [`workflows/README.md`](./workflows/README.md) explains the current workflow status and why this folder exists even though the Teller Agent does not yet have a dedicated Mastra workflow object.
