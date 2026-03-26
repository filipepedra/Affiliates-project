# Plano: Extrair `/resources` para Stage Dedicado no Sync Pipeline

## Resumo

Vamos criar um novo stage `resources` imediatamente após `consents`, tornando a descoberta de recursos explícita no pipeline e removendo chamadas redundantes de `/resources` dentro de `accounts-details` e `credit-cards-details`.  
O plano preserva comportamento não-fatal com fallback para inventário persistido, mantém compatibilidade com o fluxo atual e atualiza progresso/UI/testes/docs de ponta a ponta.

## Decisões Fechadas

1. Política de falha do novo stage: **não-fatal com fallback** para inventário persistido.
2. Nome público do stage (`step`): **`resources`**.

## Escopo e Resultado Esperado

1. Tornar `resources` um stage próprio no pipeline, logo após `consents`.
2. Garantir que o pipeline continue executando mesmo com falha parcial em `/resources`, reaproveitando baseline persistida.
3. Atualizar tipos, projeção de progresso, labels de UI, testes e documentação para refletir o novo stage.
4. Não alterar schema Prisma nem contratos de banco.

## Mudanças de Interfaces Públicas/Tipos

1. Tipo `SyncStep` passa a incluir `resources` em `/Users/thomasmachado/.codex/worktrees/3334/teller/src/types/sync.ts`.
2. Hook/client também passa a aceitar `resources` em `/Users/thomasmachado/.codex/worktrees/3334/teller/src/hooks/use-sync-job.ts`.
3. APIs de status (`GET /api/open-finance/sync/[jobId]` e `GET /api/open-finance/sync/latest`) poderão retornar `step: "resources"` via payload existente em:
   `/Users/thomasmachado/.codex/worktrees/3334/teller/src/app/api/open-finance/sync/[jobId]/route.ts` e `/Users/thomasmachado/.codex/worktrees/3334/teller/src/app/api/open-finance/sync/latest/route.ts`.
4. `meta.stepStatus` e `meta.stepErrors` passam a poder incluir a chave `resources` (aditivo, retrocompatível).

## Plano Técnico (Decision Complete)

### 1) Atualizar tipagem e progresso base

1. Adicionar `resources` ao union `SyncStep` em `/Users/thomasmachado/.codex/worktrees/3334/teller/src/types/sync.ts`.
2. Adicionar `resources` ao union local de `step` em `/Users/thomasmachado/.codex/worktrees/3334/teller/src/hooks/use-sync-job.ts`.
3. Atualizar `STEP_PROGRESS` em `/Users/thomasmachado/.codex/worktrees/3334/teller/src/open-finance/syncUserPipeline.ts` para incluir `resources` entre `consents` e `accounts-details`, com estes valores finais:
   `consents=10`, `resources=15`, `accounts-details=20`, `accounts-balance=30`, `account-transactions=45`, `credit-cards-details=55`, `bills=60`, `credit-cards-limits=65`, `card-transactions=75`, `unified=90`, `categorization-enqueued=99`.
4. Atualizar `STEP_PROGRESS_TARGETS` em `/Users/thomasmachado/.codex/worktrees/3334/teller/src/lib/sync-job-progress.ts` para manter UX macro e incluir `resources`:
   `consents=0`, `resources=10`, `accounts-details=20`, `accounts-balance=27`, `account-transactions=33`, `credit-cards-details=40`, `bills=45`, `credit-cards-limits=50`, `card-transactions=55`, `unified=60`.

### 2) Criar stage `resources` no pipeline

1. Em `/Users/thomasmachado/.codex/worktrees/3334/teller/src/open-finance/syncUserPipeline.ts`, inserir `withStep(jobId, "resources", ...)` logo após `consents`.
2. Dentro do novo stage:
   chamar `syncResourcesInventoryForConsents(approvedConsents.map(...))`, preencher `resourceInventoryByConsent`, recalcular `availableAccountResourceKeys` e `availableCardResourceKeys`, e atualizar `meta` com `resourcesSynced`, `resourcesAvailableAccounts`, `resourcesAvailableCards`, `resourcesUnavailable`.
3. Mensagem do stage: `Resources synced: <n>`.
4. O stage `resources` permanece **não-fatal** (não adicionar em `FATAL_STEPS`).
5. Manter o preload de baseline por DB (`prisma.resource.findMany`) já existente antes dos stages, para fallback robusto em falhas totais inesperadas.

### 3) Remover chamadas de `/resources` dos stages de detalhe

1. Em `accounts-details` (`/Users/thomasmachado/.codex/worktrees/3334/teller/src/open-finance/syncUserPipeline.ts`), remover a chamada direta a `syncResourcesInventoryForConsents` e usar apenas o inventário já preparado no stage `resources`.
2. Em `credit-cards-details`, remover o fallback condicional:
   `if (resourceInventoryByConsent.size === 0) syncResourcesInventoryForConsents(...)`.
3. Manter a filtragem por `available*ResourceKeys` exatamente como está, consumindo o snapshot do stage `resources`.
4. Se `resourceInventoryByConsent` estiver vazio por falha geral, stages seguintes continuam com baseline existente (comportamento degradado, não interrompendo o job).

### 4) Ajustes de observabilidade e resposta de status

1. Garantir que `stepStatus.resources` e `stepErrors.resources` sejam gravados automaticamente pelo `withStep`.
2. Tornar métricas de resources visíveis no endpoint de status adicionando campos ao `SAFE_META_FIELDS` em `/Users/thomasmachado/.codex/worktrees/3334/teller/src/app/api/open-finance/sync/[jobId]/route.ts`:
   `resourcesSynced`, `resourcesAvailableAccounts`, `resourcesAvailableCards`, `resourcesUnavailable`.
3. Não alterar shape dos endpoints além desses campos opcionais de `meta` e novo valor de `step`.

### 5) UI de progresso

1. Adicionar label para `resources` em `/Users/thomasmachado/.codex/worktrees/3334/teller/src/components/sync-progress-bar.tsx`.
2. Texto definido: `Descobrindo recursos`.
3. Manter os agrupamentos atuais de contas/cartões/categorização sem mudanças de semântica.

### 6) Testes

1. Atualizar `/Users/thomasmachado/.codex/worktrees/3334/teller/src/lib/sync-job-progress.test.ts` para validar projeção do novo step `resources` (10%).
2. Atualizar `/Users/thomasmachado/.codex/worktrees/3334/teller/src/open-finance/syncUserPipeline.smoke.test.ts`:
   validar presença do stage `resources` no fluxo e que falha nesse stage não encerra job (continua para stages seguintes).
3. Atualizar `/Users/thomasmachado/.codex/worktrees/3334/teller/src/components/sync-progress-bar.test.tsx` para cobrir label de `resources`.
4. Atualizar `/Users/thomasmachado/.codex/worktrees/3334/teller/src/hooks/use-sync-job.test.tsx` com cenário de payload contendo `step: "resources"` (tipagem/comportamento).
5. Atualizar testes de latest/status somente se houver snapshots/expects sensíveis ao progresso projetado por step.

## Cenários de Aceite

1. Job RUNNING exibe `step="resources"` após `consents` e antes de `accounts-details`.
2. Falha parcial em `/resources` para um consent não interrompe job e usa snapshot persistido daquele consent.
3. Falha não-fatal no stage `resources` registra `meta.stepStatus.resources="failed"` e o job continua.
4. `accounts-details` e `credit-cards-details` não chamam mais `/resources` diretamente.
5. UI mostra texto “Descobrindo recursos” quando `step="resources"`.
6. Progresso projetado continua chegando em 60 antes de `categorization-enqueued` e mantém janela 61..99 para categorização.

## Documentação a Atualizar

1. Atualizar ordem e diagrama do pipeline em `/Users/thomasmachado/.codex/worktrees/3334/teller/docs/backend/sync-open-finance-data.md` incluindo stage `resources` após `consents`.
2. Atualizar seções “Pipeline: stages and order” e blocos de descrição de estágios para refletir que `/resources` acontece em stage dedicado.
3. Ajustar exemplos de progresso/descrições de step quando necessário em `/Users/thomasmachado/.codex/worktrees/3334/teller/docs/frontend/components.md` se mencionar etapa específica.

## Execução e Validação

1. Rodar `npx tsc --noEmit`.
2. Rodar `npm run test -- syncUserPipeline.smoke.test.ts sync-job-progress.test.ts sync-progress-bar.test.tsx use-sync-job.test.tsx`.
3. Rodar suíte completa (`npm run test`) se os testes direcionados passarem e houver tempo de CI local.

## Assunções e Defaults

1. Não haverá mudança de schema de banco (`SyncJob.step` continua `String?`).
2. O fallback por inventário persistido permanece o comportamento padrão para indisponibilidade de `/resources`.
3. A nomenclatura pública do stage será `resources` em API, meta e UI.
4. Mudanças são retrocompatíveis para consumidores existentes que tratam `step` como string livre.
