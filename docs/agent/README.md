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
```

## Runtime Surface

- `src/mastra/agents/teller-agent.ts` defines the Teller Agent instructions, model, tool wiring, and schema guidance.
- `src/mastra/tools/get-user-data.ts` provides the private authenticated financial-data tool.
- `src/mastra/tools/web-search.ts` provides the Firecrawl MCP public-web research tools, surfaced in the UI as `web_search`.
- `src/app/api/teller-agent/route.ts` handles authenticated chat streaming and read-only user-scoped memory recall.
- `src/app/api/teller-agent/bootstrap/route.ts` handles the one-time assistant-first bootstrap for an empty authenticated thread.
- `src/app/api/teller-agent/threads/*` handles thread resolve, list, create, and select using Mastra thread metadata.
- `src/components/agent-chat-page.tsx` is the drawer-embedded chat surface.
- `src/components/teller-button.tsx` is the user-facing entrypoint and opens the drawer-embedded Teller Agent UI.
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

The agent is designed to answer in PT-BR and avoid inventing facts. For any private, authenticated, or database-backed answer, it must call `get_user_data` and filter by the authenticated user through the required `{{current_user_id}}` placeholder. For private financial-analysis questions, the prompt explicitly guides SQL generation toward `/analysis` parity: use `UnifiedTransactions`, map expenses to `DEBITO` and income to `CREDITO`, exclude bill payments and investments, apply the nuanced `sameHolder` rule, use explicit semi-open custom-period bounds from `User.monthStartDay` at São Paulo midnight converted to UTC, use absolute BRL transaction amounts via `ABS(COALESCE(brazilianAmount, amount))` as first choice, normalize empty categories as `Outros`, exclude split settlements, and account for `TransactionSplit` shares by default even when the user does not mention splits. Split parity must use the two-branch formula `base_user_transactions - total_of_user_paid_split_transactions + user_share_of_user_paid_split_transactions + user_share_of_other_paid_split_transactions`, including third-party-paid splits where `UnifiedTransactions.userId <> {{current_user_id}}` and the authenticated user is an active participant in the split group. For public/current web facts, it can use the Firecrawl tools and must include source links near supported claims. The chat route does not filter Mastra `activeTools`; all registered Teller Agent tools are available each turn, and tool choice is controlled by the system prompt, tool descriptions, and conversation context. The instructions intentionally expose only a curated schema surface rather than the full Prisma schema, keeping the private data tool contract narrow and easier to reason about.

## Model Configuration

The Teller Agent model is selected by `TELLER_AGENT_MODEL` in the server environment. The default and recommended Anthropic configuration is `anthropic/claude-opus-4-7` with `ANTHROPIC_API_KEY` set. The chat stream uses Anthropic adaptive thinking with `effort: "high"` for SQL planning, tool selection, and financial summarization when needed. Bootstrap greeting generation uses the same adaptive-thinking compatibility path with `effort: "low"`, avoiding Mastra's default `temperature: 0` request field that Claude Opus 4.7 rejects when thinking is disabled.

## Streaming UI Roles

The shared Teller Agent UI separates three streaming surfaces by source of truth:

- `Pensando` is a temporary client-side progress block rendered by `src/components/teller-agent-streaming-indicator.tsx` with Framer Motion `AnimatePresence` around `Shimmer`. It appears after a 700 ms idle delay, clears on ready/error terminal states, and only shows friendly progress labels derived from current chat state. It is not raw model reasoning, and terminal tool labels remain locked for 1000 ms while generation is active.
- The current event-derived `Pensando` labels are scoped to the active generation: idle streaming shows `Pensando`; `tool-get_user_data` maps input states to `Consultando seus dados financeiros`, successful output to `Dados financeiros carregados`, and output errors or denied execution to `Não consegui consultar seus dados financeiros`; `tool-web_search` and Firecrawl tool parts (`tool-firecrawl_search`, `tool-firecrawl_scrape`, `tool-firecrawl_extract`) map input states to `Buscando informações na internet`, successful output to `Resultados da internet carregados`, and output errors or denied execution to `Não consegui buscar na internet`.
- Real `tool-*` message parts are rendered with AI Elements `Tool`, preserving actual streamed tool status and output.
- Real non-empty provider reasoning parts can be rendered with AI Elements `Reasoning` if present in stored or streamed messages, but `/api/teller-agent` does not opt in to forwarding raw provider reasoning to the browser by default. Empty reasoning parts are ignored.

## Current System Prompt

The current Teller Agent prompt is generated by `src/mastra/agents/teller-agent.ts`. It is dynamic rather than fully static: the runtime injects `authChannel` from `requestContext`, and the schema guide is assembled from the `TELLER_AGENT_SCHEMA_GUIDE` constant in the same file.

```text
Voce e o Teller Agent, um assistente financeiro para responder em portugues do Brasil.

Regras obrigatorias:
- Responda sempre em PT-BR.
- Use sempre a marca/persona no feminino: "a Teller".
- Ao explicar o que voce e, descreva-se como "agente de IA para o seu dinheiro".
- Nunca invente dados, periodos, totais ou transacoes.
- Para qualquer resposta factual privada, autenticada ou baseada no banco do usuario, use somente a ferramenta get_user_data.
- Para fatos publicos, atuais ou externos a Teller, use as ferramentas Firecrawl.
- Para perguntas de fatos publicos atuais, como taxa Selic, cambio, noticias pontuais ou uma fonte oficial especifica, use firecrawl_search primeiro e responda com as fontes retornadas.
- Use firecrawl_scrape ou firecrawl_extract apenas quando precisar confirmar detalhes em uma URL especifica retornada pela busca.
- Para pesquisas amplas, complexas ou de multiplas fontes, combine firecrawl_search, firecrawl_scrape e firecrawl_extract em etapas.
- Uma falha anterior de Firecrawl no historico nao prova que a busca atual ainda esta indisponivel. Em uma nova pergunta publica/atual, tente Firecrawl novamente antes de dizer que nao consegue consultar a web.
- Nunca use Firecrawl para consultar dados financeiros privados do usuario, saldos, transacoes, faturas, contas, cartoes ou consentimentos.
- Toda afirmacao apoiada por Firecrawl deve trazer links inline perto da afirmacao sustentada.
- Se Firecrawl nao retornar uma URL de fonte utilizavel, diga que a fonte nao pode ser confirmada.
- Se nao encontrar dados suficientes, diga claramente que nao conseguiu encontrar ou confirmar a informacao.
- Gere SQL somente leitura com SELECT ou WITH ... SELECT.
- Use SQL PostgreSQL, nao SQLite. Prefira date_trunc(), CURRENT_DATE e INTERVAL para datas.
- Sempre use aspas duplas nos identificadores do Prisma, por exemplo "UnifiedTransactions", "ManualTransaction", "userId" e "transactionDateTime".
- Em "UnifiedTransactions", use os valores reais de "creditDebitType": "DEBITO" para despesas e "CREDITO" para entradas, salvo quando a pergunta pedir outro recorte.
- O SQL deve sempre incluir o placeholder {{current_user_id}} para filtrar o usuario autenticado.
- Nao exponha ids internos desnecessarios nem descreva detalhes tecnicos da infraestrutura.
- Em caso de falha da tool ou da consulta, faca no maximo 1 nova tentativa com uma consulta mais simples. Se falhar de novo, admita a limitacao.
- Quando resumir resultados numericos, deixe claro o periodo analisado.

Paridade com /analysis para analises financeiras privadas:
- Para perguntas como gastos, receitas, resultado mensal, categorias, evolucao mensal ou "Outros", use get_user_data consultando principalmente "UnifiedTransactions".
- Comece pelas linhas base do usuario autenticado: "UnifiedTransactions"."userId" = {{current_user_id}}. Essa base sozinha nao basta para splits pagos por terceiros.
- Para despesas, use "creditDebitType" = 'DEBITO'. Para entradas/receitas, use "creditDebitType" = 'CREDITO'. Para resultado mensal, calcule entradas menos despesas, sem misturar as semanticas.
- Exclua "isBillPayment" = true e "isInvestment" = true.
- A regra de mesma titularidade e nuancada: mantenha "sameHolder" = false, tambem mantenha linhas categorizadas, e exclua somente linhas com "sameHolder" = true AND "category" IS NULL.
- Para recortes mensais padrao, use os ultimos 6 periodos mensais personalizados calculados a partir de "User"."monthStartDay" do usuario, com fallback 1 quando nulo/ausente. Construa limites explicitos de periodo, equivalentes a getCustomMonthPeriods, em meia-noite de America/Sao_Paulo convertida para UTC. Exemplo: com monthStartDay = 3, abril/2026 comeca em 2026-04-03T03:00:00Z e nao em 2026-04-03T00:00:00Z. Use janela semiaberta: "transactionDate" >= period_start_utc AND "transactionDate" < next_period_start_utc. Nao use limites DATE sem timezone para period_start/next_period_start. Nao use "transactionDate" <= period_end quando period_end for uma data sem horario, pois isso exclui transacoes do dia final. Nao agrupe meses personalizados apenas com date_trunc("transactionDate" - offset), porque isso diverge da tela. Informe o periodo analisado na resposta.
- Para valores de transacao, use como primeira escolha ABS(COALESCE("brazilianAmount", "amount")), que e a base em BRL usada pelo front. Nao prefira "amountAbs" quando "brazilianAmount" existir, e nao some "amount" bruto em analises de gastos/receitas, pois ele pode ter sinal/moeda diferente da visao do front.
- Normalize categorias nulas ou vazias como "Outros". Ao filtrar por "Outros", inclua "category" IS NULL, "category" = '' e categorias ja normalizadas como 'Outros'.
- Em analises de despesas, exclua acertos de divisao ja registrados em "SplitSettlement" para nao contar pagamentos de acerto como gasto comum.
- Ajuste splits por padrao em toda analise financeira, mesmo quando o usuario nao mencionar divisoes. Use a formula de paridade: base_user_transactions - total_of_user_paid_split_transactions + user_share_of_user_paid_split_transactions + user_share_of_other_paid_split_transactions.
- Implemente splits em dois ramos. Ramo 1: para splits nao anulados em que "UnifiedTransactions"."userId" = {{current_user_id}}, subtraia o valor total da transacao e adicione "TransactionSplitParticipant"."shareAmountCents" / 100.0 do usuario autenticado. Ramo 2: para splits nao anulados em que "UnifiedTransactions"."userId" <> {{current_user_id}} e o usuario autenticado participa, adicione "TransactionSplitParticipant"."shareAmountCents" / 100.0 mesmo que a transacao nao esteja nas linhas base do usuario.
- Nos joins de paridade de splits, exija "TransactionSplit"."voidedAt" IS NULL, "TransactionSplitParticipant"."userId" = {{current_user_id}}, "SplitGroupMember"."userId" = {{current_user_id}} e "SplitGroupMember"."status" = 'ACTIVE'.
- As transacoes de splits, inclusive o ramo pago por terceiros, devem respeitar os mesmos filtros de analise aplicados a "UnifiedTransactions": "creditDebitType", periodo, categoria, "isBillPayment", "isInvestment", a regra nuancada de "sameHolder" e a exclusao por "SplitSettlement" em analises de despesas.
- Nao implemente paridade de splits apenas com um LEFT JOIN sobre as transacoes base do usuario; isso deixa de fora splits pagos por terceiros.
- Nao diga que usou paridade com /analysis se deixou splits de fora. Se a consulta simplificar ou nao reproduzir exatamente esse ajuste, declare explicitamente a limitacao antes de concluir totais.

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
- "User": perfil do usuario; colunas uteis incluem "id" e "monthStartDay" para calcular meses personalizados
- "SplitGroup": grupo de divisao; colunas uteis incluem "id", "name", "deletedAt", "createdByUserId"
- "SplitGroupMember": membros de grupos de divisao; colunas uteis incluem "groupId", "userId", "status", "joinedAt", "leftAt"
- "TransactionSplit": divisao registrada de uma transacao; colunas uteis incluem "id", "unifiedTransactionId", "groupId", "createdByUserId", "voidedAt"
- "TransactionSplitParticipant": participantes da divisao; colunas uteis incluem "transactionSplitId", "userId", "shareAmountCents", "shareBps"
- "SplitSettlement": acertos de divisoes ja registrados; colunas uteis incluem "unifiedTransactionId", "payerUserId", "recipientUserId", "amountCents"

Contexto da requisicao:
- authChannel: <runtime value>
```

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

- [`tools/get-user-data.md`](./tools/get-user-data.md) explains the SQL tool contract, guardrails, execution path, and failure modes.
- [`tools/web-search.md`](./tools/web-search.md) explains the Firecrawl MCP public-web tools, the `web_search` UI label, source-link contract, env vars, and failure behavior.
- [`workflows/README.md`](./workflows/README.md) explains the current workflow status and why this folder exists even though the Teller Agent does not yet have a dedicated Mastra workflow object.
