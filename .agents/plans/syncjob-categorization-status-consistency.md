# SyncJob Status Consistency for Categorization Completion

## Summary

Corrigir a inconsistência entre estado persistido e estado exibido: `SyncJob` só pode ficar `SUCCESS` quando a categorização realmente terminar.  
Decisões já fechadas:
- Falha final de categorização após retries esgotados: **`ERROR`**.
- Incluir **backfill SQL** para corrigir jobs legados com `SUCCESS` + pendências.

## Scope

- Ajustar máquina de estados do sync/categorização.
- Remover projeção “virtual” de `SUCCESS -> RUNNING` como fonte primária de verdade.
- Finalização explícita do job no worker/orquestrador de categorização.
- Backfill operacional para dados já inconsistentes.
- Atualização completa de testes e documentação.

## Out of Scope

- Introdução de novo enum de status (ex.: `PARTIAL_SUCCESS`).
- Mudança de política de retries/concurrency da categorização além do necessário para finalização correta.

---

## Public Interfaces / Behavior Changes

### API behavior changes

1. `GET /api/open-finance/sync/[jobId]` e `GET /api/open-finance/sync/latest`
- Antes: podiam retornar `RUNNING` mesmo com `SyncJob.status = SUCCESS` (projeção).
- Depois: status retornado deve refletir o estado persistido; projeção apenas ajusta progresso/mensagem para `RUNNING` real em `categorization-enqueued`.

2. Admin `POST /api/admin/sync-status`
- Antes: contagem de finalizados/running podia depender de projeção em cima de `SUCCESS` inconsistente.
- Depois: estados agregados refletem job persistido; sem “maquiar” sucesso como running.

### Status lifecycle (novo comportamento alvo)

- `RUNNING` ao longo do pipeline.
- Após enfileirar categorização, permanece `RUNNING` (não fecha como sucesso).
- `SUCCESS` somente quando `remainingCategorizationCount == 0`.
- `ERROR` quando retries de categorização esgotarem com pendências (ou quando cap de fanout impedir progresso completo).

---

## Implementation Plan

### 1. Ajustar fechamento no pipeline principal
**Arquivo:** `/Users/thomasmachado/.codex/worktrees/3e05/teller/src/open-finance/syncUserPipeline.ts`

1. Alterar etapa final:
- Remover fechamento automático com:
  - `status: SUCCESS`
  - `message: "Sync completed"`
  - `finishedAt: now`
2. Encerrar pipeline em estado “aguardando categorização”:
- Manter `status: RUNNING`.
- `step: "categorization-enqueued"`.
- Mensagem de progresso (ex.: “Categorizando transações...”).
3. Ajustar `STEP_PROGRESS["categorization-enqueued"]` para `99` (100 reservado para sucesso real).

### 2. Finalização transacional no fluxo de categorização
**Arquivo:** `/Users/thomasmachado/.codex/worktrees/3e05/teller/src/inngest/functions/categorize-transactions.ts`

Adicionar helper(s) de finalização do job por `dedupeKey = ${userId}:sync` com atualização idempotente/concorrente (`updateMany` com guarda de estado/`updatedAt`):

1. `finalizeSyncJobIfCategorizationCompleted(userId)`
- Conta pendências elegíveis (`category null` + filtros atuais).
- Se `remaining == 0` e job em `RUNNING`/`categorization-enqueued`, marca:
  - `status: SUCCESS`
  - `progressPct: 100`
  - `message: "Sync completed"`
  - `error: null`
  - `finishedAt: now`

2. `finalizeSyncJobAsCategorizationError(userId, reason, remainingCount)`
- Para retries esgotados ou cap de fanout:
  - `status: ERROR`
  - `message` em português para UI
  - `error` em português para UI
  - `finishedAt: now`
  - `meta` enriquecido com motivo (`categorizationRetriesExhausted`, `categorizationRemainingAfterRetries`, `categorizationFailureReason`, timestamp)

Pontos de chamada:
- No fanout, quando `enqueuedCount === 0`: chamar `finalizeSyncJobIfCategorizationCompleted`.
- No worker de chunk, após processamento/requeue: chamar `finalizeSyncJobIfCategorizationCompleted`.
- Em `handleChunkRetries` quando orçamento de retry acabar: chamar `finalizeSyncJobAsCategorizationError`.
- No caso `fanout pagination cap reached`: finalizar como `ERROR` com motivo específico para não deixar job em limbo.

### 3. Ajustar projeção de status para não mascarar inconsistência
**Arquivo:** `/Users/thomasmachado/.codex/worktrees/3e05/teller/src/lib/sync-job-progress.ts`

1. Remover lógica que força `RUNNING` quando `job.status = SUCCESS` e ainda há pendências.
2. Manter projeção de progresso/fase somente quando `job.status = RUNNING` em `categorization-enqueued`.
3. Preservar leitura de `categorizationTotal` para barra de progresso.
4. Manter compatibilidade para terminais (`SUCCESS`, `ERROR`, `CANCELED`) sem override de status.

### 4. Ajustar agregação admin
**Arquivo:** `/Users/thomasmachado/.codex/worktrees/3e05/teller/src/app/api/admin/sync-status/route.ts`

1. Garantir que métricas de `finished/running/failed` usem estado persistido final após mudanças.
2. Confirmar que `isProcessing` encerra corretamente com `ERROR` em falha de categorização.
3. Manter `remaining` e `totalDiscovered` como observabilidade operacional.

### 5. Backfill SQL para jobs legados inconsistentes
**Entrega:** script SQL operacional (documentado em runbook interno)

Critério de seleção:
- `SyncJob.status = SUCCESS`
- `step = 'categorization-enqueued'`
- `remaining eligible uncategorized > 0`

Ação:
- Marcar como `ERROR`.
- Preencher `message/error` em português.
- Atualizar `meta` com marcadores de falha/remaining/timestamp.
- Definir `finishedAt` se ausente.

Execução:
- Rodar no branch de produção do Neon (main), em janela controlada.
- Logar quantidade de linhas afetadas antes/depois.

### 6. Documentação
**Arquivo:** `/Users/thomasmachado/.codex/worktrees/3e05/teller/docs/backend/sync-open-finance-data.md`

Atualizar:
- Semântica de conclusão do sync.
- Faixa real de progresso da categorização (`61..99`, não `90..99`).
- Regras de terminalização (`SUCCESS` quando concluído, `ERROR` em retries esgotados/cap).
- Seção curta de runbook para backfill.

---

## Test Plan (must-pass)

### Unit / integration updates

1. `/Users/thomasmachado/.codex/worktrees/3e05/teller/src/open-finance/syncUserPipeline.smoke.test.ts`
- Ajustar expectativa final: pipeline termina em `RUNNING` após enfileirar categorização (não `SUCCESS` imediato).

2. `/Users/thomasmachado/.codex/worktrees/3e05/teller/src/inngest/functions/__tests__/categorize-transactions.test.ts`
- Novo teste: fanout com `enqueuedCount=0` finaliza `SUCCESS`.
- Novo teste: último chunk concluído (`remaining=0`) finaliza `SUCCESS`.
- Novo teste: retries esgotados finaliza `ERROR` + meta de falha.
- Novo teste: cap de fanout finaliza `ERROR` com reason específico.

3. `/Users/thomasmachado/.codex/worktrees/3e05/teller/src/lib/sync-job-progress.test.ts`
- Remover cenário que espera `SUCCESS` projetado como `RUNNING`.
- Adicionar cenário de `RUNNING` real em categorização pendente.
- Confirmar terminais não são sobrescritos.

4. `/Users/thomasmachado/.codex/worktrees/3e05/teller/src/app/api/open-finance/sync/[jobId]/route.test.ts`
5. `/Users/thomasmachado/.codex/worktrees/3e05/teller/src/app/api/open-finance/sync/latest/route.test.ts`
6. `/Users/thomasmachado/.codex/worktrees/3e05/teller/src/app/api/admin/sync-status/route.test.ts`
- Atualizar snapshots/expectativas para nova semântica de status.

### Acceptance scenarios

1. Caso feliz:
- Sync inicia -> `RUNNING`.
- Categorização executa -> ao zerar pendências, `SUCCESS` e 100%.

2. Falha de categorização (retries esgotados):
- Job termina `ERROR`.
- `finishedAt` preenchido.
- `meta` contém razão e `remaining`.

3. Fanout sem itens:
- Job fecha `SUCCESS` imediatamente no orquestrador.

4. Fanout cap atingido:
- Job fecha `ERROR` (não fica preso em running).

5. Regressão de UX:
- Não pode existir `SUCCESS` persistido com spinner de progresso ativo para o mesmo job.

---

## Rollout & Monitoring

1. Deploy de código.
2. Rodar backfill SQL.
3. Validar em produção:
- Query de sanidade: zero linhas com `status=SUCCESS AND step='categorization-enqueued' AND remaining>0`.
- Sentry: monitorar eventos `retry-exhausted` e novos motivos de finalização.
- Dashboard admin: verificar queda de jobs “presos”.

---

## Assumptions (explicit)

1. Sem alteração de schema/enum em `SyncJobStatus`.
2. `ERROR` representa corretamente “sync incompleto por falha de categorização”.
3. Mensagens de erro visíveis ao usuário permanecem em português.
4. A finalização de categorização continuará assíncrona via Inngest (sem bloquear pipeline síncrono).
