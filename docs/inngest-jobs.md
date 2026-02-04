## Overview

Este documento descreve como as funções de categorização no Inngest se relacionam, quais eventos disparam o fluxo e como a orquestração por fanout funciona. O fluxo foi desenhado para aproveitar o limite de 300s do Fluid Compute com margem de segurança, dividindo o trabalho em chunks pequenos e paralelos por usuário. Também documenta os pontos do código onde o job é enfileirado e como acompanhar a execução localmente.

## Diagram

```mermaid
flowchart TD
  A[Sync pipeline / API] -->|transaction/categorize.requested| B[Categorization Orchestrator]
  B --> C[Fetch uncategorized transactions]
  C -->|limit FANOUT_LIMIT| D[Split into chunks]
  D -->|transaction/categorize.chunk| E[Categorization Chunk Worker]
  E --> F[categorizeTransactionsBatch]
  F --> G[Update unified transactions]
  C -->|hasMore| H[Enqueue next page]
  H -->|transaction/categorize.requested| B
```

## Funções registradas no Inngest

As funções são registradas no endpoint de Inngest em `src/app/api/inngest/route.ts`:

- **Categorization Orchestrator**
  Função de fanout. Escuta o evento `transaction/categorize.requested` e orquestra a criação de chunks.

- **Categorization Chunk Worker**
  Função worker. Escuta o evento `transaction/categorize.chunk` e executa a categorização do lote.

- **Open Finance Sync User**
  Função de sync por usuário (não detalhada aqui, mas é quem dispara o evento inicial em alguns fluxos).

## Eventos e gatilhos

Eventos usados no fluxo:

- `transaction/categorize.requested`
  **Evento de entrada** para o orquestrador. Disparado quando existem transações sem categoria para um usuário.

- `transaction/categorize.chunk`
  **Evento interno** criado pelo orquestrador, contendo um subset de `transactionIds` para processamento.

## Onde o evento inicial é disparado

O evento `transaction/categorize.requested` é enfileirado em dois pontos principais:

1. **Pipeline de Sync Open Finance**
   Arquivo: `src/open-finance/syncUserPipeline.ts`
   Step: `categorization-enqueued`

2. **Endpoint de Sync de Unified Transactions**
   Arquivo: `src/app/api/unified-transactions/sync/route.ts`
   Quando `result.needsCategorization === true`

## Orquestração (Fanout)

A função **Categorization Orchestrator** faz:

1. Busca transações sem categoria (filtros: `category = null`, `isInvestment = false`, `sameHolder = false`, `isBillPayment = false`).
2. Ordena por `transactionDateTime DESC` e `id DESC`.
3. Limita a busca com `FANOUT_LIMIT`.
4. Divide em chunks de `CHUNK_SIZE`.
5. Enfileira um evento `transaction/categorize.chunk` por chunk.
6. Se encontrou exatamente `FANOUT_LIMIT`, enfileira nova página com `cursorId`.

### Parâmetros atuais (orquestrador)

- `FANOUT_LIMIT = 200`
- `CHUNK_SIZE = 5` (aumenta throughput por execução mantendo chunk controlado)
- Concurrency do orchestrator: `limit: 1` por `userId`

### Logs úteis do orchestrator

- `📦 Fanout: found X uncategorized...`
- `🚀 Fanout: enqueued Y chunks (Z transactions)...`

## Processamento de chunks

A função **Categorization Chunk Worker** recebe:

```ts
{
  userId: string,
  transactionIds: string[]
}
```

Fluxo:

1. Busca apenas as transações do chunk (evita duplicidade).
2. Chama `categorizeTransactionsBatch(...)` com `timeBudgetMs`.
3. Atualiza as categorias em batch com `updateMany`.
4. Loga IDs e resumo do chunk.

### Parâmetros atuais (worker)

- `TIME_BUDGET_MS = 200000`
- Concurrency do worker: `limit: 4` por `userId`
- `CONCURRENT_LIMIT = 1` dentro do `categorizeTransactionsBatch` (limite de chamadas LLM simultâneas por worker)

### Concorrência efetiva de LLM

- Cada worker processa até `CONCURRENT_LIMIT = 1` chamada LLM em paralelo.
- Com `limit: 4` por `userId`, o teto por usuário fica em **até 4 chamadas LLM simultâneas**.
- `CHUNK_SIZE = 5` define o tamanho do lote, mas o paralelismo real dentro do chunk é controlado por `CONCURRENT_LIMIT`.

## ⚙️ Parâmetros de execução (categorização)

### Fanout / Orquestração (Inngest)

Arquivo: `src/inngest/functions/categorize-transactions.ts`

- `CHUNK_SIZE = 5` (tamanho do chunk por evento)
- `TIME_BUDGET_MS = 200000` (budget por chunk antes de reenqueue)
- `FANOUT_LIMIT = 200` (máx de transações buscadas por página no fanout)
- `FANOUT_FETCH_LIMIT = FANOUT_LIMIT + 1` (fetch extra para saber se há mais)
- `MAX_FANOUT_PAGES = 10` (limite de páginas de fanout por execução)
- `MAX_CHUNK_RETRIES = 2` (retries de chunk remanescente)
- `retries: 3` na função `categorize-uncategorized-transactions-fanout`
- `concurrency: { limit: 1, key: "event.data.userId" }` no fanout (1 por usuário)
- `retries: 3` na função `categorize-uncategorized-transactions` (worker de chunk)
- `concurrency: { limit: 4, key: "event.data.userId" }` no worker (até 4 chunks por usuário)
- Backoff do retry: `Math.min(30, 5 * 2 ** (retry - 1))` segundos

### Variáveis de ambiente (defaults)

- `CATEGORIZATION_CHUNK_SIZE=5`
- `CATEGORIZATION_TIME_BUDGET_MS=200000`
- `CATEGORIZATION_CONCURRENT_LIMIT=1`
- `CATEGORIZATION_HARD_TIMEOUT_MS=120000`
- `CATEGORIZATION_STRUCTURED_PARSE_RETRIES=1`
- `OPEN_FINANCE_TOKEN_MANAGER_TTL_MS=3600000`

### Batching interno da categorização

Arquivo: `src/lib/transactions/categorization/transaction-categorization-with-cache.ts`

- `BATCH_SIZE = 400` (lote de transações processado por vez)
- `CONCURRENT_LIMIT = 1` (processamento paralelo dentro do batch)
- `CATEGORY_UPDATE_CONCURRENCY = 3` (concurrency dos `updateMany` por categoria)
- `timeBudgetMs` (recebido do job; usado para cortar e reenqueue)

### Timeout de chamada LLM

Arquivo: `src/lib/transactions/categorization/llm-caller.ts`

- `HARD_TIMEOUT_MS = 120000` (120s por chamada LLM)

### Timeout do endpoint Inngest (Vercel)

Arquivo: `src/app/api/inngest/route.ts`

- `export const maxDuration = 300` (limite 300s por execução de função)

## Por que isso evita timeout

- Cada execução processa **poucas transações** (chunks).
- O worker tem um **time budget** abaixo de 300s.
- O fanout distribui o trabalho em **vários eventos paralelos**.

## Como testar localmente (Inngest Dev Server)

1. Garanta que `http://localhost:3000/api/inngest` foi acessado (registro das funções).
2. No Inngest Dev UI, envie:

```json
{
  "name": "transaction/categorize.requested",
  "data": { "userId": "<USER_ID>" }
}
```

3. Verifique na UI:

- 1 run do **Categorization Orchestrator**
- vários runs do **Categorization Chunk Worker**

4.  Logs do `npm run dev` devem mostrar:

- `📦 Fanout: found ...`
- `🚀 Fanout: enqueued ...`
- `🏷️ Categorizando ... (chunk)`

## Observabilidade e volume esperado

O orquestrador agora registra o evento `[Fanout Metrics]` em `console.info` e adiciona uma `Sentry.addBreadcrumb` com `category: "categorization.fanout"`. Esses registros incluem `userId`, quantos chunks foram enviados (`chunks`), quantas transações foram colocadas em fila (`transactions`) e se há uma próxima página (`hasNextPage`), então acompanhe-os para monitorar o volume real de eventos.

Com `FANOUT_LIMIT = 200`, `CHUNK_SIZE = 5` e `MAX_CHUNK_RETRIES = 2`, cada página com 200 transações gera:

- 1 orchestrador (`transaction/categorize.requested`)
- ~40 eventos de chunk (`transaction/categorize.chunk`) por página (200 / 5 arredondado para cima)
- Até 2 tentativas extras por chunk em caso de `timeBudgetExceeded`

Isso significa que 100 usuários com 1.000 transações cada podem gerar cerca de 34.000 eventos Inngest em uma única execução (~5 orchestradores + ~335 chunk events por usuário), logo vale monitorar uso e ajustar `CHUNK_SIZE`/`FANOUT_LIMIT` se a fila começar a saturar.

## Troubleshooting e dashboards recomendados

### O que fazer se a categorização parar de progredir?

1. Verifique o console (dev/local) ou os logs de produção em busca do evento `[Fanout Metrics]` e dos breadcrumbs `categorization.fanout`. Eles mostram quantos chunks foram enfileirados e se há página seguinte.
2. Olhe para os runs de `transaction/categorize.chunk` na UI do Inngest: runs em erro ou sem progresso indicam que o chunk está preso.
3. Busque os logs `⚠️`, `🔁` e `🛑` do chunk worker, especialmente o `🛑 Skipping ...`, para entender se o budget de retries foi atingido.
4. Consulte o Sentry (breadcrumb + exceção) para pegar o stack/erro e aproximar o problema da fonte (LLM, banco ou validação).

### O que significa esgotar o orçamento de retries?

O worker só tenta reenfileirar os mesmos IDs por `MAX_CHUNK_RETRIES = 2` vezes. Assim que o `retryCount` chega a 2, aparece a mensagem `🛑 Skipping ...` e as transações são deixadas em aberto. Monitorar essa mensagem (logs ou alertas) ajuda a decidir se o `CHUNK_SIZE`, o `TIME_BUDGET_MS` ou o comportamento do LLM deve ser ajustado para evitar faltas.

### Métricas e dashboards recomendados

- Capture os `[Fanout Metrics]` para entender quantos dados são divididos por página e por usuário, e correlacione com as quotas do Inngest.
- Crie painéis que contem `transaction/categorize.chunk` (sucesso x erro), `chunk retry` e `time_budget_exceeded` para observar retrocessos ou regressões no tempo de execução.
- Acompanhe o número de `transaction/categorize.requested` e `transaction/categorize.chunk` por segundo para garantir que o aumento de tráfego não exploda sua cota de eventos.
- Use os breadcrumbs `category: "categorization.fanout"` no Sentry para relacionar rapidamente um erro a um batch específico.

## Notas de configuração

### Time budget

O valor `TIME_BUDGET_MS = 200000` deixa ~100 segundos de margem antes do limite de 300s do Fluid Compute, então cada chunk tenta terminar em até ~200s. Ajuste esse número com cuidado (e atualize esta documentação) se precisar de mais throughput, mas acompanhe métricas para garantir que as chamadas às LLMs ainda respeitem o limite.
