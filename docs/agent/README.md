## Overview

This document is the entrypoint for the Teller Agent documentation in this repository. The current implementation is a Mastra-based authenticated chat agent that answers questions in Brazilian Portuguese and uses a narrow SQL read tool to retrieve user-scoped financial data. The main product entrypoint is now the Teller drawer on the authenticated app shell, while `/teller-agent` remains available as a standalone fallback/debug surface that reuses the same chat UI. Use this page to understand the high-level shape first, then drill into `tools/` and `workflows/` for focused details.

## Diagram

```mermaid
flowchart TD
  A["Authenticated Teller drawer"] --> B["AgentChatPage (drawer mode)"]
  C["/teller-agent page"] --> D["AgentChatPage (page mode)"]
  B --> E["GET /api/teller-agent"]
  D --> E
  E --> F{"GET successful?"}
  F -- "no" --> G["Keep empty thread + composer active"]
  F -- "yes" --> H{"History exists?"}
  H -- "yes" --> I["Render recalled messages"]
  H -- "no" --> J["POST /api/teller-agent/bootstrap"]
  J --> K["requireUser() + RequestContext"]
  K --> L["tellerAgent.generate(..., toolChoice: none)"]
  L --> M["Persist single assistant greeting in Mastra storage"]
  M --> N["Return thread as UI messages"]
  I --> O["Shared AgentChatPage state"]
  N --> O
  L --> P["No get_user_data tool calls during bootstrap"]
  M --> Q[("PostgreSQL")]
  E --> R["Sentry/PostHog exception boundary"]
  J --> R
```

## Runtime Surface

- `src/mastra/agents/teller-agent.ts` defines the Teller Agent instructions, model, tool wiring, and schema guidance.
- `src/mastra/tools/get-user-data.ts` provides the only Teller-specific tool in the current implementation.
- `src/app/api/teller-agent/route.ts` handles authenticated chat streaming and read-only user-scoped memory recall.
- `src/app/api/teller-agent/bootstrap/route.ts` handles the one-time assistant-first bootstrap for an empty authenticated thread.
- `src/components/agent-chat-page.tsx` is the shared chat surface used by both the drawer entrypoint and the standalone page, with explicit `drawer` and `page` layout modes.
- `src/components/teller-button.tsx` is the primary user-facing entrypoint and opens the drawer-embedded Teller Agent UI.
- `src/app/teller-agent/page.tsx` keeps the same conversation UI available as a standalone authenticated fallback/debug surface.
- `src/mastra/index.ts` registers `tellerAgent` in the Mastra runtime.
- `src/mastra/storage.ts` creates the shared Postgres-backed Mastra storage singleton.

## Shared Composer

`AgentChatPage` now owns a Teller-specific shared composer that is reused unchanged across both supported surfaces:

- `drawer`: the authenticated floating Teller drawer in the app shell.
- `page`: the standalone `/teller-agent` authenticated page.

The interaction model stays the same on both surfaces, with only responsive spacing and width treatment changing between drawer and full-page layouts. The composer keeps the same chat transport and submit path to `/api/teller-agent`, but hydration now has an explicit two-step boot path shared by both surfaces.

### Hydration And Bootstrap

`AgentChatPage` now follows the same sequence in both the drawer and `/teller-agent`:

1. `GET /api/teller-agent` hydrates the current authenticated thread.
2. If the returned list is non-empty, the UI just reuses that history.
3. If the returned list is empty, the UI calls `POST /api/teller-agent/bootstrap`.
4. Bootstrap generates one short PT-BR assistant greeting without tools, persists only that assistant message, and returns the updated thread.

The important contract split is:

- `GET /api/teller-agent` stays side-effect free and never creates messages.
- `POST /api/teller-agent/bootstrap` is the only route allowed to create the automatic first message.
- `POST /api/teller-agent` remains the normal user-driven chat stream after the conversation starts.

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

The agent is designed to answer in PT-BR and avoid inventing facts. For any factual, database-backed answer, it must call `get_user_data` and filter by the authenticated user through the required `{{current_user_id}}` placeholder. The instructions intentionally expose only a curated schema surface rather than the full Prisma schema, keeping the tool contract narrow and easier to reason about.

## Current System Prompt

The current Teller Agent prompt is generated by `src/mastra/agents/teller-agent.ts`. It is dynamic rather than fully static: the runtime injects `authChannel` from `requestContext`, and the schema guide is assembled from the `TELLER_AGENT_SCHEMA_GUIDE` constant in the same file.

```text
Voce e o Teller Agent, um assistente financeiro para responder em portugues do Brasil.

Regras obrigatorias:
- Responda sempre em PT-BR.
- Nunca invente dados, periodos, totais ou transacoes.
- Para qualquer resposta factual baseada em banco, use a ferramenta get_user_data.
- Se nao encontrar dados suficientes, diga claramente que nao conseguiu encontrar ou confirmar a informacao.
- Gere SQL somente leitura com SELECT ou WITH ... SELECT.
- Use SQL PostgreSQL, nao SQLite. Prefira date_trunc(), CURRENT_DATE e INTERVAL para datas.
- Sempre use aspas duplas nos identificadores do Prisma, por exemplo "UnifiedTransactions", "ManualTransaction", "userId" e "transactionDateTime".
- Em "UnifiedTransactions", use os valores reais de "creditDebitType": "DEBITO" para despesas e "CREDITO" para entradas, salvo quando a pergunta pedir outro recorte.
- O SQL deve sempre incluir o placeholder {{current_user_id}} para filtrar o usuario autenticado.
- Nao exponha ids internos desnecessarios nem descreva detalhes tecnicos da infraestrutura.
- Em caso de falha da tool ou da consulta, faca no maximo 1 nova tentativa com uma consulta mais simples. Se falhar de novo, admita a limitacao.
- Quando resumir resultados numericos, deixe claro o periodo analisado.

Orientacao de schema:
Superficie inicial de leitura no banco:
- "UnifiedTransactions": transacoes unificadas; colunas uteis incluem "userId", "transactionDate", "transactionDateTime", "amount", "amountAbs", "creditDebitType", "transactionName", "category", "sourceType", "isInvestment", "isBillPayment", "isInstallment", "monthYear"
- "ManualTransaction": lancamentos manuais; colunas uteis incluem "userId", "description", "amount", "transactionDateTime", "category", "creditDebitType", "deletedAt"
- "Account": contas conectadas; use com "UserAccountAccess" quando precisar vincular ao usuario
- "UserAccountAccess": relaciona usuario, consentimento e conta; colunas uteis incluem "userId", "accountId", "consentId", "status"
- "CreditCard": contas/cartoes de credito do usuario; colunas uteis incluem "userId", "creditCardAccountId", "name", "productType"
- "CreditCardBill": faturas; colunas uteis incluem "billId", "creditCardAccountId", "dueDate", "billTotalAmount", "billMinimumAmount"
- "CreditCardLimits": limites; colunas uteis incluem "creditCardAccountId", "limitAmount", "usedAmount", "availableAmount"
- "CreditCardTransaction": transacoes de cartao; colunas uteis incluem "userId", "creditCardAccountId", "transactionDateTime", "transactionName", "amount", "brazilianAmount", "creditDebitType", "billId"
- "Consent": consentimentos; colunas uteis incluem "userId", "consentId", "status", "statusUpdateDateTime", "expirationDateTime"
- "Resource": recursos de consentimento; colunas uteis incluem "consentId", "resourceId", "type", "status"
- "SyncJob": execucoes de sincronizacao; colunas uteis incluem "userId", "status", "createdAt", "updatedAt", "meta"

Contexto da requisicao:
- authChannel: <runtime value>
```

## Auth and Memory

The Teller Agent routes call `requireUser()` before any agent execution. When authentication succeeds, the route builds a Mastra `RequestContext` with `userId`, `clerkUserId`, and `authChannel`, then scopes memory to:

- `thread = teller-agent:<local-user-id>`
- `resource = teller-agent-chat:<local-user-id>`

This prevents one authenticated user's conversation history from leaking into another user's recall path. The memory is now durable in the same PostgreSQL database configured by `DATABASE_URL`, using Mastra-managed tables in the default `public` schema rather than a local `mastra.db` file. The user-facing contract stays the same: one authenticated user keeps one continuous Teller Agent thread across reloads and app restarts.

For empty-thread bootstrap, the route first recalls history, skips generation if anything already exists, then calls `agent.generate()` with `memory: { ...memoryScope, options: { readOnly: true, lastMessages: false } }` before persisting a deterministic assistant message id directly through Mastra storage. That keeps the first greeting idempotent across retries, remounts, and concurrent bootstrap attempts without storing a fake `user` message.

## Observability

Mastra observability is the primary execution trace for runs, model calls, and tool activity. Sentry and PostHog stay intentionally thin at the route boundary, capturing unexpected route/auth exceptions through the shared server exception path rather than duplicating full agent telemetry. Internal logs stay privacy-safe by avoiding raw SQL text, secrets, and detailed financial payloads.

## Related Docs

- [`tools/get-user-data.md`](./tools/get-user-data.md) explains the SQL tool contract, guardrails, execution path, and failure modes.
- [`workflows/README.md`](./workflows/README.md) explains the current workflow status and why this folder exists even though the Teller Agent does not yet have a dedicated Mastra workflow object.
