# Migração do agendador diário de sync: Vercel Cron -> Inngest

## Resumo

Vamos remover o agendamento diário da Vercel e passar o gatilho automático para uma função agendada no Inngest, mantendo o horário em **04:00 BRT (07:00 UTC)** e ativando esse schedule **somente em produção**.  
Também vamos remover agora a rota automática antiga (`/api/cron/sync-open-finance`) e todas as referências associadas, como você decidiu.

## Escopo fechado (decisões já tomadas)

1. Estratégia: **migração total** para Inngest.
2. Horário: **04:00 BRT** (equivalente a `0 7 * * *` em UTC).
3. Ambientes: **somente produção**.
4. Fallback: **remover agora** a rota automática antiga (`/api/cron/sync-open-finance`).

## Mudanças importantes de API/interfaces/tipos

1. Endpoint removido: `GET /api/cron/sync-open-finance`.
2. Config de agendamento removida de `/Users/thomasmachado/.codex/worktrees/a1db/teller/vercel.json` (`crons` da Vercel).
3. Novo agendamento no Inngest via função com trigger `cron: "0 7 * * *"` (UTC).
4. Variável `CRON_SECRET` deixa de ser obrigatória e será removida de `/Users/thomasmachado/.codex/worktrees/a1db/teller/.env.sample`.
5. `SyncTrigger` continua sem mudança de schema (segue usando `SyncTrigger.CRON` para runs agendadas).

## Plano de implementação (decision-complete)

1. Criar uma função Inngest dedicada ao agendamento diário em `/Users/thomasmachado/.codex/worktrees/a1db/teller/src/inngest/functions/daily-open-finance-sync.ts`.
2. Nessa função, usar `inngest.createFunction` com trigger de cron `0 7 * * *`, `id` estável e `retries` configurado para falhas transitórias.
3. Implementar o corpo da função reutilizando as rotinas já consolidadas: `markStaleSyncJobs()` e `enqueueDailyOpenFinanceSync()` de `/Users/thomasmachado/.codex/worktrees/a1db/teller/src/lib/cron-sync.ts`.
4. Se `enqueueDailyOpenFinanceSync()` retornar `status: "error"`, lançar erro para acionar retry do Inngest; se sucesso, retornar resumo com métricas.
5. Adicionar instrumentação Sentry da função agendada (início/sucesso/falha) com namespace novo de heartbeat (`inngest.sync-open-finance.*`) para não confundir com o heartbeat da rota antiga.
6. Exportar a nova função em `/Users/thomasmachado/.codex/worktrees/a1db/teller/src/inngest/functions/index.ts`.
7. Registrar essa função em `/Users/thomasmachado/.codex/worktrees/a1db/teller/src/app/api/inngest/route.ts` com gate de ambiente para produção apenas (comportamento: em preview/dev não registrar o schedule).
8. Remover o endpoint antigo apagando `/Users/thomasmachado/.codex/worktrees/a1db/teller/src/app/api/cron/sync-open-finance/route.ts`.
9. Remover os testes desse endpoint antigo em `/Users/thomasmachado/.codex/worktrees/a1db/teller/src/app/api/cron/sync-open-finance/route.test.ts`.
10. Limpar `/Users/thomasmachado/.codex/worktrees/a1db/teller/vercel.json` removendo a função e o `cron` da rota antiga; manter somente o que for necessário para `sync-open-finance-manual`.
11. Atualizar `/Users/thomasmachado/.codex/worktrees/a1db/teller/.env.sample` removendo `CRON_SECRET` e mantendo somente as variáveis de Inngest como requisito de agendamento.
12. Atualizar `/Users/thomasmachado/.codex/worktrees/a1db/teller/src/app/api/test/sync-status/route.ts` para refletir o novo modelo (status de readiness com Inngest em vez de `CRON_SECRET`, endpoint de referência `/api/inngest` e horário 04:00 BRT/07:00 UTC).
13. Atualizar documentação de fluxo em `/Users/thomasmachado/.codex/worktrees/a1db/teller/docs/backend/sync-open-finance-data.md` trocando o bloco “Daily cron via `/api/cron/...`” por “Daily scheduler via Inngest”.
14. Atualizar `/Users/thomasmachado/.codex/worktrees/a1db/teller/docs/inngest-jobs.md` adicionando a nova função agendada e seu papel de enqueue diário.

## Testes e cenários

1. Criar teste unitário novo em `/Users/thomasmachado/.codex/worktrees/a1db/teller/src/inngest/functions/__tests__/daily-open-finance-sync.test.ts` cobrindo:
2. Cenário de sucesso: chama `markStaleSyncJobs`, chama `enqueueDailyOpenFinanceSync`, retorna resumo.
3. Cenário de erro lógico: `enqueueDailyOpenFinanceSync` com `status: "error"` gera exceção para retry.
4. Cenário de falha inesperada: exceção em qualquer etapa é propagada e registrada.
5. Rodar `npm run test` com foco nos testes alterados.
6. Rodar `npx tsc --noEmit`.
7. Após deploy de produção, validar no Inngest que a função aparece com cron `0 7 * * *` e próximo run correto.
8. Validar no Vercel que não há mais `crons` ativos do projeto.
9. Executar run manual da função no Inngest UI para smoke test imediato e confirmar criação/reuso de `SyncJob` com trigger `CRON`.

## Critérios de aceite

1. Não existe mais agendamento em `vercel.json` para sync automático.
2. A rota `/api/cron/sync-open-finance` não existe mais no app.
3. O agendamento diário existe no Inngest em produção e dispara às 07:00 UTC.
4. O enqueue diário continua funcionando sem regressão de dedupe e sem quebrar `sync-open-finance-manual`.
5. Observabilidade (logs/Sentry) permite distinguir claramente execuções agendadas pelo Inngest.

## Assunções e defaults explícitos

1. `04:00 BRT` será implementado como `0 7 * * *` em UTC.
2. Produção usa configuração de Inngest funcional (`INNGEST_SIGNING_KEY` e `INNGEST_EVENT_KEY` já existentes no ambiente).
3. Não há usuários ativos, então remoção imediata da rota automática é aceitável.
4. O endpoint manual admin `/api/cron/sync-open-finance-manual` permanece ativo.
