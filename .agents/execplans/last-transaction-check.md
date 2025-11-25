# Registrar última checagem de transações (lastTransactionCheck)

Este ExecPlan é um documento vivo. Mantenha as seções `Progress`, `Surprises & Discoveries`, `Decision Log` e `Outcomes & Retrospective` atualizadas conforme o trabalho avança. Este plano segue `.agents/PLANS.md`.

## Purpose / Big Picture

Hoje `lastTransactionUpdate` marca apenas a última vez que entrou transação nova; em alguns fluxos ela só muda quando houve novidades, noutros sempre. Isso causa divergência e força syncs completos desnecessários. Vamos introduzir `lastTransactionSync` em contas e cartões para registrar a última tentativa de sync bem-sucedida, mesmo sem novidades, e alinhar o uso de cada campo: `lastTransactionUpdate` = último registro novo; `lastTransactionSync` = última checagem concluída. O resultado visível: dashboards e jobs saberão distinguir “checado recentemente” de “entrou coisa nova”, reduzindo trabalho e melhorando diagnósticos.

## Progress

- [x] (2025-11-25 15:05Z) Criar colunas `lastTransactionCheck` em Account e CreditCard (schema + migration).
- [x] (2025-11-25 15:15Z) Adaptar serializers/types para expor o novo campo no frontend.
- [x] (2025-11-25 15:35Z) Atualizar rotas/lib de sync (API e cron) para setar `lastTransactionCheck` em toda execução bem-sucedida e manter `lastTransactionUpdate` somente quando houver transações novas.
- [x] (2025-11-25 15:45Z) Ajustar hooks de sync para usar `lastTransactionCheck` em rate-limit e escolha de sync completo vs. incremental; persistir updates no cache.
- [x] (2025-11-25 16:05Z) Atualizar scripts de sync/manual (`scripts/sync-user-data.ts`, testes de rota de status) para preencher/ler o novo campo.
- [x] (2025-11-26 20:00Z) Renomear `lastTransactionCheck` para `lastTransactionSync` em schema, migrations e código (través de nova migration e atualização de referências).  
- [ ] Rodar/tests de verificação (lint, unit) e validar manualmente um fluxo de sync sem novas transações observando os campos.
- [ ] Registrar Outcomes & Retrospective.

## Surprises & Discoveries

- `prisma migrate dev` falhou no shadow DB faltando tabela `UnifiedTransactions`; contornei gerando migration manual `20251125000000_add_last_transaction_check` (ALTER TABLE add column). Evidence: Prisma P3006/P1014 error.
- `npm run lint` falhou por avisos/erros preexistentes (unused vars, prettier, types any) em áreas não tocadas; não corrigido neste escopo.

## Decision Log

- Exposição do campo no payload: expor `lastTransactionCheck` em serializers e no endpoint de status para front/diagnóstico; adição não-breaking. Rationale: permitir heurística no front e visibilidade de checagens. Date/Author: 2025-11-25 / codex.

## Outcomes & Retrospective

- To be filled after implementation.

## Context and Orientation

- Banco Prisma em `prisma/schema.prisma`; modelos relevantes: `Account` e `CreditCard` já têm `lastTransactionUpdate`.
- Sincronização via backend:
  - Contas: `src/lib/transactions.ts` (rota server) e `src/lib/cron-sync.ts` (job diário).
  - Cartões: `src/lib/credit-card-transactions.ts` e `src/lib/cron-sync.ts`.
- Frontend/hooks:
  - Contas: `src/hooks/use-sync-transactions.ts`.
  - Cartões: `src/hooks/use-sync-credit-card-transactions.ts`.
- Serializers expostos ao front:
  - `src/lib/serializers/account.ts`, `src/lib/serializers/credit-card.ts`.
- Scripts utilitários de sync: `scripts/sync-user-data.ts`.
- API de teste de status: `src/app/api/test/sync-status/route.ts`.
- Decisão de sync completo vs. incremental hoje usa `lastTransactionUpdate` (p.ex. >7 dias -> full).

## Plan of Work

1) Esquema e migration  
   - Renomear a coluna para `lastTransactionSync DateTime?` em `Account` e `CreditCard` no `prisma/schema.prisma`.  
   - Criar migration Prisma que faz o `ALTER TABLE ... RENAME COLUMN` (além da migration inicial que adicionou o campo).  
   - Documentar efeito esperado: coluna nullable, sem default; não alterar `lastTransactionUpdate`.

2) Serializers e tipos compartilhados  
   - Incluir `lastTransactionCheck` como campo nullable em `src/lib/serializers/account.ts` e `src/lib/serializers/credit-card.ts`.  
   - Propagar para tipos/DTOs usados no front (onde `SerializedAccount` e `SerializedCreditCard` são definidos).

3) Backend sync (rotas server)  
   - `src/lib/transactions.ts` e `src/lib/credit-card-transactions.ts`: após sync bem-sucedido, sempre atualizar `lastTransactionCheck = new Date()`. Manter `lastTransactionUpdate` apenas se `updatedTransactions` (ou equivalente) tiver tamanho > 0.  
   - Garantir que responses retornem o campo atualizado via serializer.

4) Cron job diário  
   - Em `src/lib/cron-sync.ts`, em ambos os fluxos (contas e cartões):  
     - Setar `lastTransactionSync` sempre que a chamada ao provedor e persistência ocorrerem sem erro, mesmo com 0 transações novas.  
     - Setar `lastTransactionUpdate` somente quando `openFinance...Transactions.length > 0`.  
     - Ajustar filtros `isAfter(...)` para usar `lastTransactionUpdate` como fronteira (continua igual).  
   - Atualizar estruturas temporárias e logs para citar o novo campo quando relevante.

5) Hooks frontend  
   - `src/hooks/use-sync-transactions.ts` e `src/hooks/use-sync-credit-card-transactions.ts`:  
     - Na conclusão (`onSuccess`) registrar em cache tanto `lastTransactionCheck` (sempre) quanto `lastTransactionUpdate` (apenas quando a mutation indicar novas transações; se não houver informação, atualizar só check).  
     - Calcular o critério de “>7 dias” usando `lastTransactionCheck` para decidir full vs. current; manter `lastTransactionUpdate` para UI de “última novidade”.  
     - Considerar adicionar flag na mutation response ou usar contagem retornada para saber se houve novas transações.

6) Scripts utilitários e rotas auxiliares  
   - `scripts/sync-user-data.ts`: atualizar persistência para preencher `lastTransactionSync` quando rodar sync.  
   - `src/app/api/test/sync-status/route.ts`: incluir campo no JSON de status (accounts e creditCards) para debug.

7) UI ou cálculo que consome datas  
   - Revisar rapidamente `src/app/page.tsx` e componentes que exibem “ultima atualização” para manter significado: mostrar `lastTransactionUpdate`; se necessário, adicionar tooltip ou fallback com `lastTransactionSync` (apenas se usado hoje). Documentar se não mudar nada.

8) Validação  
   - Rodar `npm run lint` e `npm run test`.  
   - Passo manual: iniciar app (`npm run dev`), executar um sync de conta sem novas transações; verificar no banco (via Prisma Studio ou log) que `lastTransactionCheck` mudou e `lastTransactionUpdate` não. Repetir com transação nova para ver ambos mudarem.

9) Documentar decisões e resultados  
   - Atualizar `Progress`, `Decision Log`, `Surprises & Discoveries`, e `Outcomes & Retrospective` conforme o trabalho avança.

## Concrete Steps

- Trabalho no diretório: `/Users/thomasmachado/Github/worktrees/matiola`.
- Comandos previstos (executar à medida que for implementando):
    npm run lint
    npm run test
    npm run dev
  Para gerar migration:
    npx prisma migrate dev --name add_last_transaction_check
  Para inspecionar dados (opcional):
    npx prisma studio

## Validation and Acceptance

- Critério principal: após um sync sem novas transações, `lastTransactionCheck` deve avançar e `lastTransactionUpdate` permanecer igual para a conta/cartão.  
- Após um sync com novas transações, ambos avançam.  
- Hooks devem escolher sync incremental quando `lastTransactionCheck` < 7 dias, independentemente de `lastTransactionUpdate`.  
- `npm run lint` e `npm run test` passam.  
- API de status (`/api/test/sync-status`) exibe `lastTransactionCheck`.

## Idempotence and Recovery

- Migration Prisma é idempotente em ambiente dev; se falhar, ajustar schema e reexecutar `migrate dev`.  
- Atualizações que escrevem `lastTransactionCheck` são não destrutivas; rodar sync múltiplas vezes apenas atualiza o timestamp.  
- Em caso de falha parcial no cron/rota, repetir o sync não duplica transações porque inserts usam `createMany` com `skipDuplicates`/`upsert`.

## Artifacts and Notes

- Adicionar exemplos curtos de logs ao concluir as etapas (atualizar esta seção posteriormente).

## Interfaces and Dependencies

- Prisma modelos `Account` e `CreditCard` ganham campo `lastTransactionCheck: DateTime?`.  
- Serializers `SerializedAccount` e `SerializedCreditCard` passam a expor `lastTransactionCheck: Date | null`.  
- Funções de sync devem seguir contrato:  
  - Atualizar `lastTransactionCheck` em sucesso.  
  - Atualizar `lastTransactionUpdate` somente quando `newTransactionsCount > 0`.  
- Hooks front devem usar `lastTransactionSync` para heurística de recência; `lastTransactionUpdate` permanece indicativo de novidade.

---
Revision note: Initial version created 2025-11-25 to define addition of `lastTransactionCheck` for accounts and credit cards and align sync semantics.
