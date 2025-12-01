# Backend Sync Orchestration (Inngest) – ExecPlan

## Objetivo
Migrar o fluxo de sincronização/categorização da home para o backend, unificando cron, script `sync-user` e sincronização manual em um único pipeline via Inngest. O front apenas dispara e consulta status.

## Escopo
- Criar pipeline única `syncUserPipeline` (orquestração) em `src/open-finance/syncUserPipeline.ts` usando helpers por etapa.
- Tabela `sync_jobs` (Prisma) para status/dedupe/auditoria dos jobs.
- Endpoints: `POST /api/open-finance/sync` (start) e `GET /api/open-finance/sync/:jobId` (status).
- Evento Inngest `open-finance/sync.requested` chamando a pipeline; updates de progresso em `sync_jobs`.
- Ajustar cron e script `sync-user` para enfileirar o mesmo evento (default); flag opcional inline só para debug.
- Home passa a usar start + polling; remove orquestração client-side.

## Regras de modo
- `mode`: `auto|full|incremental`.
  - Front/manual: `auto` (default) → pipeline decide full na primeira sync (sem lastSync), incremental depois.
  - Cron: `incremental`.
  - Script `sync-user`: `full` (backfill manual).

## Concurrency e limites
- Inngest concurrency por `userId` para sync (`key: sync-{userId}`) → evita duplicidade.
- Categorização já possui função e concurrency próprias; manter chave por `userId` (`category-{userId}`) para não travar usuários diferentes.
- Chunk de categorização existente (50) mantido; só enfileirar se houver novas transações.

## Status API (conceito)
- `status`: pending|running|success|error|canceled
- `step`: consents|accounts|account-transactions|credit-cards|bills|card-transactions|unified|categorization-enqueued
- `progressPct`: 0–100 (mapping fixo por etapa; ajuste fino com contadores se disponível)
- `meta`: { newTransactions, accountsSynced, creditCardsSynced, categorizedQueued }
- `error`: message (se houver)

## Prisma: sync_jobs (conceito)
- id (uuid), userId, status, step, progressPct, mode, trigger (manual|cron|script), dedupeKey (userId+mode), message, error, meta (json), startedAt, finishedAt, createdAt, updatedAt.
- Índices: (userId), (status), (createdAt). `meta` apenas agregados, nada sensível.

## Etapas do pipeline (alto nível)
1) Lock/dedupe job (status pending→running).
2) Sync consents.
3) Sync accounts.
4) Sync account transactions (full ou incremental por conta).
5) Sync credit cards.
6) Sync bills.
7) Sync credit-card transactions (full/incremental).
8) Sync unifiedTransactions + detect novas.
9) Se novas transações: enfileirar `transaction/categorize.requested` com `userId`.
10) status success/error + `finishedAt`.

### Dedupe
- Se já existir job `pending|running` para o mesmo `userId`, o POST retorna 200 com `jobId` existente (não cria outro). Novo job só se último estiver `success|error|canceled`.

## Integrações existentes a reutilizar
- `lib/cron-sync.ts` (extrair lógica para helpers usados pelo pipeline e pelo cron).
- `lib/sync-new-unified-transactions` e evento de categorização Inngest já em uso.
- Utils de cursor em `lib/sync-cursor`.
- Sentry: capturar exceções e adicionar breadcrumbs/contexts com `jobId`, `userId`, `step`, `mode`, `trigger` na pipeline e nas rotas.

## UX home
- Hook `useSyncStatus` para polling do `jobId`; start no mount se usuário sem sync recente.
- Progress bar usa `progressPct` + `step`; toasts em success/error.
- Remover efeitos encadeados atuais da home.
- Manter skip para ADMIN em dev apenas no front (não bloquear no endpoint).

## Testes
- Unit: pipeline decide modo e chama helpers na ordem certa; mapeamento de status/progress; dedupe.
- Integration: rota POST cria job + envia evento; GET retorna status; pipeline atualiza job (mock Inngest client).

## Riscos / mitigação
- Limite Inngest Hobby (50k exec/mês): com ~4 tx/dia e 100 usuários ≈ 27–33k exec/mês (ok). Monitorar retries/chunks.
- Backlog grande: limitar concurrency global; enfileirar categorização só se novas transações.
- Tempo de step: manter chunk pequeno, retries com backoff; observabilidade via sync_jobs.

## Decisões adicionais
- HTTP start: 201 quando cria novo job; 200 quando reutiliza job ativo; 400 para requisição inválida; 503 se Inngest indisponível; 500 para erro interno.
- Inngest indisponível: não há caminho inline; retornar 503 com mensagem clara.
- Script `sync-user`: padrão enfileirar (full); flag `--inline` opcional para debug imprime progresso local.
- Cron: mantém frequência a cada 2 dias; enfileirar em batches (ex.: 20 usuários/min) com concurrency global do sync limitada (ex.: 5) e chave por `userId`.
- Cancel/timeouts: sem cancel por enquanto; timeouts viram `error` e são reportados ao Sentry.
