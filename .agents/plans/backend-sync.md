# Backend Sync Orchestration via Inngest

This ExecPlan is a living document and must follow `.agents/PLANS.md`. Keep `Progress`, `Surprises & Discoveries`, `Decision Log`, and `Outcomes & Retrospective` updated as work proceeds.

## Purpose / Big Picture

After implementing this plan, a user’s transaction sync and categorization will run entirely in the backend through a single Inngest-driven pipeline. The frontend will only start a sync and poll status; cron and the `sync-user` script will reuse the same pipeline. Observable behavior: starting a sync returns a `jobId`; polling shows progress; transactions are unified and categorized without client orchestration. The pipeline will be more granular and fault‑tolerant: accounts/card listing or detail failures (e.g., API quota 423) will not block balances, bills, limits, or transaction sync for entities already known in the database.

## Progress

- [x] (2025-12-01T18:57Z) Create Prisma schema/table `sync_jobs` with indices and migrate. (Schema added; migration applied `20251201185735_sync_jobs`.)
- [x] (2025-12-01T15:30Z) Implement `src/open-finance/syncUserPipeline.ts` (orchestrator + helpers) with mode auto/full/incremental and progress updates. (Orchestrator scaffolded with step tracking, progress, Sentry, enqueue categorize; core sync steps currently placeholders.)
- [x] (2025-12-01T15:35Z) Add Inngest function `open-finance/sync.requested` wired to the pipeline with per-user concurrency and retries.
- [x] (2025-12-01T15:45Z) Add API routes `POST /api/open-finance/sync` and `GET /api/open-finance/sync/:jobId` using sync_jobs and Inngest enqueue.
- [x] (2025-12-01T19:30Z) Implement real sync steps via `src/open-finance/sync-steps.ts` and wire into `syncUserPipeline` (consents, accounts, txs, cards, bills, card txs, unified + categorize enqueue).
- [x] (2025-12-01T19:45Z) Cron now enfileira jobs (enqueue mode) in batches with mode incremental.
- [x] (2025-12-01T20:00Z) Script `sync-user` enfileira evento por padrão; `--inline` roda pipeline direto.
- [x] (2025-12-01T20:20Z) Home page refatorada para start/polling de sync via novo endpoint; progress bar consome status do job.
- [x] (2025-12-01T20:25Z) Adapt cron (every 2 days) and `scripts/sync-user` to enqueue the same event; add `--inline` debug flag.
- [x] (2025-12-01T20:25Z) Update home page logic to start sync, poll status, drive existing progress bar via status API, keep admin-dev skip.
- [x] (2025-12-01T20:25Z) Add Sentry breadcrumbs/tags (jobId, userId, step, mode, trigger) and error capture in pipeline and routes. (Added navigation hook in instrumentation-client, guarded Inngest PUT handler to avoid parse errors.)
- [x] (2025-12-08T19:05Z) Prisma/schema/migrations alinhados com prod; `SyncJob.dedupeKey` marcado como `@unique`, migration extra removida, Prisma Client regenerado, `prisma migrate status` ok.
- [x] (2025-12-08T19:20Z) POST `/api/open-finance/sync` agora gera `id` (randomUUID) e reaproveita/atualiza `SyncJob` por `dedupeKey`, evitando P2002 em chamadas concorrentes/repetidas.
- [ ] (2025-12-09T17:30Z) Tests: adicionados unitários para `enqueueSyncJob` (dedupe, P2002, erro de enqueue), integração do `performDailyTransactionSync` com helper mockado, POST `/api/open-finance/sync` com helper mockado, CLI script `sync-user-data` com exit/enqueue/reuse, e smoke do `syncUserPipeline` garantindo update inicial. Suite completa ainda falha por issues pré-existentes (ESM `decode-uri-component` via `query-string` em api/consents e `use-bank-connection` JSX parsing). Lint/tests gerais pendentes.
- [ ] (pending) Outcomes & retrospective updated after implementation.
- [x] (2025-12-09T00:00Z) Remover hooks de sync direto da UI (`use-sync-transactions`, `use-sync-credit-card-transactions`, stubs em modo admin) e seus usos, consolidando 100% do fluxo no pipeline Inngest.
- [x] (2025-12-09T15:10Z) Removed the `--inline` mode from the `sync-user` script, keeping only Inngest enqueue.
- [x] (2025-12-09T15:40Z) Renamed trigger `MANUAL` to `CLIENT` to clarify jobs started from the client UI.
- [x] (2025-12-09T17:05Z) Unificar os três entrypoints (rota, cron, script) via helper de enqueue que cria/reusa `syncJob` antes de publicar o evento Inngest, com trigger correto.
- [x] (2025-12-09T18:45Z) Renomear função de cron para `enqueueDailyOpenFinanceSync`, ajustar rotas para `/sync-open-finance`, enriquecer logs com tags de contexto e atualizar testes/imports conforme novo nome.
- [x] (2025-12-10T16:30Z) Remover `mode` como input do evento/rota/cron/script; decisão incremental vs full passa para os estágios `account-transactions` e `card-transactions` com base em `lastTransactionSync` (<6 dias usa endpoint \*-current; fallback em vazio/erro; ≥6 dias ou nulo usa full). Coluna `mode` vira observabilidade do modo efetivo; dedupeKey deixa de depender de mode; atualizar testes/observabilidade.
- [x] (2025-12-11T00:00Z) Refactor pipeline into granular, best‑effort stages with DB fallback: `accounts-details`, `accounts-balance`, `account-transactions`, `credit-cards-details`, `bills`, `credit-cards-limits`, `card-transactions`. Later stages still run if earlier ones fail, using persisted DB entities when needed.

## Surprises & Discoveries

- P2002 em `SyncJob.dedupeKey` após torná-lo único; chamadas de sync repetidas/concurrentes criavam novo row em vez de reutilizar. Corrigido reaproveitando/atualizando o job existente e tratando corrida de criação.
- Consents com scopes só de cartão ou só de conta estavam sendo usados para todos os endpoints, resultando em `PERMISSOES_INVALIDAS` nos chamados de contas/cartões. Falta de filtro por permissões mínimas no pipeline.
- serializeConsent removia `consentId`, retornando apenas `id/urn`; pipeline lia `consent.consentId` e passava `undefined` ao token manager, gerando tokens `consent:undefined` e `PERMISSOES_INVALIDAS`.
- Cron diário e script CLI enfileiravam eventos sem criar `syncJob`; o pipeline falhava no `prisma.syncJob.update` inicial e o polling não encontrava status para esses jobs. (Descoberto ao revisar dedupe/trigger por entrada.)
- Suite de testes completa falha por problemas anteriores: `query-string`/`decode-uri-component` não transpilado em testes de API (`api.test.ts`, `/consents/create`) e parsing JSX em `use-bank-connection.test.tsx`. Novos testes do helper/cron passam isoladamente.

## Decision Log

- Decision: Use a single orchestrator `syncUserPipeline` in `src/open-finance` with helpers in the same module; Inngest event `open-finance/sync.requested` calls it.  
  Rationale: keeps one code path for cron, script, and client-triggered sync.  
  Date/Author: 2025-12-01 / assistant.
- Decision: Dedupe by userId—if a job is pending/running, POST returns 200 with existing jobId; new job only when last is success/error/canceled.  
  Rationale: avoids duplicate work and conflicting writes.  
  Date/Author: 2025-12-01 / assistant.
- Decision: Modes—front/client `auto` (full on first sync, incremental later), cron `incremental`, script `sync-user` default `full`.  
  Rationale: minimizes load while keeping backfill available and keeps a single execution surface.  
  Date/Author: 2025-12-01 / assistant.
- Decision: Inngest required; if unavailable, start endpoint returns 503 (no inline fallback).  
  Rationale: avoids inconsistent paths and keeps retries/observability consistent.  
  Date/Author: 2025-12-01 / assistant.
- Decision: Progress mapping reuses current home-stage percentages; status includes step labels and meta counts.  
  Rationale: preserves UX of existing progress bar.  
  Date/Author: 2025-12-01 / assistant.
- Decision: Concurrency—per-user key for sync; categorization keeps its own per-user key; global limit ~5; cron enqueues users in batches (e.g., 20/min).  
  Rationale: control load and stay within Inngest Hobby limits (~27–33k exec/month with 100 users @4 tx/day).  
  Date/Author: 2025-12-01 / assistant.
- Decision: Sentry—error capture plus breadcrumbs/tags (`jobId`, `userId`, `step`, `mode`, `trigger`); redact sensitive IDs in messages.  
  Rationale: debuggability with minimal PII exposure.  
  Date/Author: 2025-12-01 / assistant.
- Decision: Skip admin in dev remains front-only; backend accepts but front won’t call.  
  Rationale: keep DX without complicating API.  
  Date/Author: 2025-12-01 / assistant.
- Decision: `SyncJob` creation passa a setar `id` via `randomUUID` na rota de start (schema não define default).  
  Rationale: evitar ValidationError de id ausente.  
  Date/Author: 2025-12-08 / assistant.
- Decision: Deduplicação agora baseada em `dedupeKey` único; se já existe job retornamos ou reaproveitamos a mesma linha (resetando status/step/progress) e tratamos corrida P2002 retornando o job existente.  
  Rationale: respeitar constraint única e permitir re-disparos sem falha.  
  Date/Author: 2025-12-08 / assistant.
- Decision: Filtrar consents por permissões mínimas antes de usar nas etapas de contas (`ACCOUNTS_*`) e cartões (`CREDIT_CARDS_ACCOUNTS_*`) para evitar chamadas com escopos inválidos.  
  Rationale: remover erros `PERMISSOES_INVALIDAS` quando o usuário tem consents separados por produto.  
  Date/Author: 2025-12-08 / assistant.
- Decision: Incluir `consentId`/`consentIdUrn` no `serializeConsent` para manter compatibilidade com pipeline/backend que espera `consent.consentId`.  
  Rationale: evitar tokens com `consent:undefined` e erros de permissão.  
  Date/Author: 2025-12-08 / assistant.
- Decision: Eliminar caminhos de sincronização direta via hooks (`use-sync-transactions`, `use-sync-credit-card-transactions`) e deixar apenas o pipeline Inngest acionado pelo `useSyncJob`/cron/script.  
  Rationale: reduzir código morto, evitar divergência de lógica e garantir um único path de sync observável.  
  Date/Author: 2025-12-09 / assistant.
- Decision: Remove the `--inline` mode from `scripts/sync-user` to simplify and keep a single execution path (Inngest) with consistent retries/observability.  
  Rationale: avoid logic bifurcation and behavioral differences between inline and worker.  
  Date/Author: 2025-12-09 / assistant.
- Decision: Rename trigger `MANUAL` to `CLIENT` to clarify when a job was started from the client UI (vs cron or script).  
  Rationale: clearer observability and tagging for job origin.  
  Date/Author: 2025-12-09 / assistant.
- Decision: Introduzir helper único de enqueue (`enqueueSyncJob`) que cria ou reaproveita `syncJob` (dedupeKey = `userId:mode`), reseta status/step/progress/error/meta, seta trigger conforme origem (CLIENT/CRON/SCRIPT) e só então publica o evento Inngest para todos os entrypoints (rota, cron, script).  
  Rationale: impedir falha no pipeline por ausência do registro, garantir polling/deduplicação consistente em todas as origens e alinhar observabilidade.  
  Date/Author: 2025-12-09 / assistant.
- Decision: Renomear a rotina de cron para `enqueueDailyOpenFinanceSync`, alinhar rotas para `/api/cron/sync-open-finance` e enriquecer logs com tags (`action=enqueue`, `trigger=cron`, `mode=incremental`, `scope=open_finance`), atualizando imports/testes para o novo nome.  
  Rationale: refletir que o cron apenas enfileira (não processa inline), deixar claro o escopo amplo Open Finance e melhorar filtragem em observabilidade sem caminhos semânticos divergentes.  
  Date/Author: 2025-12-09 / assistant.
- Decision: `mode` deixa de ser entrada; cada estágio decide incremental vs full. `account-transactions` usa `lastTransactionSync` da conta: <6 dias → `/accounts/v2/accounts/{accountId}/transactions-current`; ≥6 dias ou `null` → `/accounts/v2/accounts/{accountId}/transactions`.  
  Rationale: mover heurística para perto dos dados de sincronização, reduzir divergência de callers e evitar parâmetro externo.  
  Date/Author: 2025-12-10 / assistant.
- Decision: `card-transactions` usa `lastTransactionSync` do cartão: <6 dias → `/credit-cards-accounts/v2/accounts/{creditCardAccountId}/transactions-current`; se vazio ou erro, tentar `/accounts/v2/accounts/{creditCardAccountId}/bills/{billId}/transactions`; ≥6 dias ou `null` → `/credit-cards-accounts/v2/accounts/{creditCardAccountId}/transactions`.  
  Rationale: alinhar cartões ao mesmo critério, com fallback a bills quando a API de current não entrega dados.  
  Date/Author: 2025-12-10 / assistant.
- Decision: Coluna `mode` em `sync_jobs` é mantida como campo de observabilidade, armazenando o modo efetivamente usado por cada run/etapa (e.g., `accounts_incremental`, `accounts_full`, `cards_incremental`, `cards_full`).  
  Rationale: preservar histórico/debug sem depender de input.  
  Date/Author: 2025-12-10 / assistant.
- Decision: Threshold de frescor é 6 dias exatos; comparar `Date.now() - lastTransactionSync < 6 * 24h`, truncando datas para UTC para evitar drift; valor parametrizável em testes (`freshnessDays` default 6).  
  Rationale: evitar timezone/clock drift e facilitar cobertura de testes.  
  Date/Author: 2025-12-10 / assistant.
- Decision: `lastTransactionSync` nulo implica sempre caminho full. Erros nos endpoints `*-current` ou retornos vazios acionam fallback (full para contas; bills/full para cartões).  
  Rationale: garantir progresso mesmo em falhas transitórias ou lacunas.  
  Date/Author: 2025-12-10 / assistant.
- Decision: `dedupeKey` passa a ser independente de mode, usando `userId:sync` para evitar jobs paralelos concorrentes do mesmo usuário agora que o modo não é parametrizado externamente.  
  Rationale: manter deduplicação eficaz após remoção do parâmetro de modo.  
  Date/Author: 2025-12-10 / assistant.

## Outcomes & Retrospective

- Pending completion.

## Context and Orientation

- Current home page (`src/app/page.tsx`) orchestrates syncing and categorization client-side via hooks like `useSyncTransactions`, `useSyncCreditCardTransactions`, and `syncUnifiedTransactions` API calls, showing a progress bar. This must move server-side.
- Backend pieces: `src/lib/cron-sync.ts` handles daily-like sync for multiple users; `src/inngest/functions/categorize-transactions.ts` processes categorization in chunks via Inngest; `src/lib/api.ts` exposes client-side axios wrappers.
- New storage: Prisma model `sync_jobs` will track job status, step, progressPct, mode, trigger, meta counts, error, timestamps; indices on `userId`, `status`, `createdAt`.
- Inngest is already configured (`src/inngest/client.ts`); new function `open-finance/sync.requested` will run the pipeline with per-user concurrency.
- Cron runs every 2 days (existing cadence) and will enqueue events instead of bespoke logic.
- Script `scripts/sync-user` exists; enqueues by default (no inline mode).
- A partir daqui, o pipeline não receberá `mode` como input; cada estágio decide incremental/full usando o `lastTransactionSync` persistido por conta/cartão, e `sync_jobs.mode` será usado apenas para registrar o modo efetivamente escolhido.
- Stages will be more granular: split account registration/details from balances and from transactions, and split credit card registration/details from bills, limits, and transactions. When a listing/details stage fails (quota/transient error), subsequent stages fall back to accounts/credit cards already stored in the user’s database.

## Plan of Work

Describe edits in order:

1. Add Prisma model `sync_jobs` with fields described in Context; run migration. Ensure idempotent re-run.
2. Implement `src/open-finance/syncUserPipeline.ts` with granular, best‑effort stages:
   - `consents`
   - `accounts-details` (list accounts, fetch details, upsert without depending on balances)
   - `accounts-balance` (fetch balances; if the list is empty/partial, use DB fallback)
   - `account-transactions` (transactions-current or full; if the list is empty/partial, use DB fallback)
   - `credit-cards-details` (list credit cards, fetch details, upsert without depending on bills/limits)
   - `bills` (fetch bills; use DB fallback when needed)
   - `credit-cards-limits` (fetch limits; use DB fallback when needed)
   - `card-transactions` (transactions-current or full; bills fallback when current fails/returns empty; if the list is empty/partial, use DB fallback)
   - `unified`
   - `categorization-enqueued`
     Each stage should catch and record its own failure in `sync_jobs` without aborting subsequent stages, except for clearly fatal guards (e.g., missing CPF). Modes incremental/full remain decided per-stage by `lastTransactionSync` as per Decision Log. Update `sync_jobs` per stage with progressPct, meta counts, and observed mode. Add Sentry tags/breadcrumbs including which source was used (API vs DB fallback).
3. Add Inngest function `open-finance/sync.requested` que recebe `jobId`, `userId`, `trigger` (sem `mode`), chama pipeline, per-user concurrency, retries com backoff, marca job success/error/finishedAt e grava modo observado.
4. Extrair helper reutilizável `enqueueSyncJob({ userId, trigger })` (provavelmente em `src/lib/open-finance/enqueue-sync-job.ts` ou similar) que calcula dedupeKey (`userId:sync`), cria ou reaproveita `syncJob` resetando status/step/progress/error/meta, seta trigger, trata P2002, e em seguida publica o evento Inngest com `{ jobId, userId, trigger }`.
5. Usar o helper na rota `src/app/api/open-finance/sync/route.ts` no lugar da lógica inline atual (remover parâmetro `mode` do payload/validação).
6. Usar o helper no cron `src/lib/cron-sync.ts` antes de enviar eventos, mantendo limites/batches e removendo dependência de `mode`.
7. Usar o helper no script CLI `scripts/sync-user-data.ts`, mantendo apenas o modo enqueue, sem flag de modo.
8. Refactor home page: replace client orchestration with call to POST start sync (unless admin dev skip), store jobId, poll status via GET, drive existing progress bar and toasts using returned step/progress/meta; remove redundant effects/hooks accordingly.
9. Add Sentry instrumentation in routes and pipeline per Decision Log, registrando endpoint escolhido por conta/cartão e fallback usado.
10. Remover hooks diretos de sync (`use-sync-transactions`, `use-sync-credit-card-transactions`, stubs admin e wiring em `FinancesView`) para que apenas o pipeline seja usado no frontend.
11. Tests: update and add unit tests for:
    - DB fallback when account/credit-card listing fails,
    - granular steps and their meta/progress,
    - incremental vs full decisions via `lastTransactionSync` and existing fallbacks,
    - the new `credit-cards-limits` stage.
      Ajustar testes existentes para novos nomes/fluxo. Rodar `npm run lint` e `npm run test` (suite geral pode ter falhas pré‑existentes; garantir que testes locais relevantes passam).
12. Renomear `performDailyTransactionSync` para `enqueueDailyOpenFinanceSync`, trocar rotas de cron para `/sync-open-finance`, enriquecer logs com tags de contexto e ajustar imports/testes para refletir o novo nome e escopo.

## Concrete Steps

- Workdir: `/Users/thomasmachado/Github/worktrees/backend-sync`.
- Commands to run during implementation (execute when relevant steps are done):
  npm run lint
  npm run test
- Prisma migration command (when model added):
  npx prisma migrate dev --name sync_jobs
- Executed: npx prisma generate (2025-12-01T15:50Z).
- Executed: npx prisma migrate dev --name sync_jobs (2025-12-01T18:57Z).

## Validation and Acceptance

- Start dev server (`npm run dev`), log in as a regular user, trigger sync from home; expect POST to return jobId, polling endpoint shows progressing steps; upon completion, unified transactions appear and categorization enqueued/completed; progress bar reflects server status.
- Cron: after a scheduled run, `sync_jobs` entries for users appear with status success; no duplicate running jobs per user. If API listing is rate‑limited, later steps still progress using DB fallback, and job meta indicates fallback source.
- Script: `npm run sync:user -- --user <id>` returns a jobId; there is no inline execution e não aceita `mode`.
- Tests: `npm run test` passes; new tests cover pipeline decisions and API behavior; `npm run lint` passes.
- Errors surface in Sentry with tags (jobId, userId, step, mode, trigger) on failures.

## Idempotence and Recovery

- Re-running start during an active job returns the existing jobId; no duplicate work.
- Prisma migration is additive; safe to rerun in dev (reset if needed) but caution on prod.
- If Inngest is unavailable, start returns 503; retry later. Failed jobs marked error can be retried with a new start request.

## Artifacts and Notes

- None yet. Add brief transcripts (HTTP start/status, test output) after execution.

## Interfaces and Dependencies

- API: POST `/api/open-finance/sync` → `{ jobId, status }`; GET `/api/open-finance/sync/:jobId` → `{ status, step, progressPct, meta, error }`.
- Inngest: event/function `open-finance/sync.requested` com payload `{ jobId, userId, trigger }`; concurrency key `sync-{userId}`; categorization already uses `transaction/categorize.requested` per user.
- Prisma model `sync_jobs`: fields id uuid, userId string, status enum, step string, progressPct int, mode enum (observabilidade do modo efetivo), trigger enum, dedupeKey string (sem `mode`), message string?, error string?, meta Json, startedAt/finishedAt/createdAt/updatedAt DateTime; indices on userId, status, createdAt.

---

Revision note (2025-12-01): Reformatted into PLANS.md-compliant ExecPlan, adding living-document sections and decisions.
Revision note (2025-12-09): Registrada decisão e passo para renomear o cron para `enqueueDailyOpenFinanceSync`, alterar rotas para `/sync-open-finance`, enriquecer logs com tags de contexto e alinhar imports/testes ao novo nome/escopo.
Revision note (2025-12-10): Atualizado para remover `mode` como entrada, mover decisão incremental/full para estágios com critério de 6 dias e fallback em erro/vazio, manter coluna `mode` apenas como observabilidade, ajustar dedupeKey e planejar alterações em eventos/entrypoints/testes.
Revision note (2025-12-11): Approved and recorded refactor to a more granular, fault‑tolerant pipeline with DB fallback and the new `credit-cards-limits` stage.
