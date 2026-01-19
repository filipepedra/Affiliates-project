## Overview

Este documento descreve como as funções de categorização no Inngest se relacionam, quais eventos disparam o fluxo e como a orquestração por fanout funciona. O fluxo foi desenhado para evitar timeouts de 60s na Vercel, dividindo o trabalho em chunks pequenos e paralelos por usuário. Também documenta os pontos do código onde o job é enfileirado e como acompanhar a execução localmente.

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
- `CHUNK_SIZE = 6` (reduz tempo por chunk para evitar timeout)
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

- `TIME_BUDGET_MS = 35000`
- Concurrency do worker: `limit: 4` por `userId`
- `CONCURRENT_LIMIT = 2` dentro do `categorizeTransactionsBatch` (limite de chamadas LLM simultâneas por worker)

### Concorrência efetiva de LLM

- Cada worker processa até `CONCURRENT_LIMIT = 2` chamadas LLM em paralelo.
- Com `limit: 4` por `userId`, o teto por usuário fica em **até 8 chamadas LLM simultâneas**.
- `CHUNK_SIZE = 6` define o tamanho do lote, mas o paralelismo real dentro do chunk é controlado por `CONCURRENT_LIMIT`.

## Por que isso evita timeout

- Cada execução processa **poucas transações** (chunks).
- O worker tem um **time budget** abaixo de 60s.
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

4. Logs do `npm run dev` devem mostrar:

- `📦 Fanout: found ...`
- `🚀 Fanout: enqueued ...`
- `🏷️ Categorizando ... (chunk)`
