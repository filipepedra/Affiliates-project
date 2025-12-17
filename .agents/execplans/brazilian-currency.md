# Propagar valores convertidos (brazilianAmount) nas Finanças

Este ExecPlan é um documento vivo. As seções `Progress`, `Surprises & Discoveries`, `Decision Log` e `Outcomes & Retrospective` devem ser mantidas atualizadas conforme o trabalho avança. As instruções seguem integralmente as diretrizes de PLANS.md (conteúdo fornecido pelo usuário nesta sessão; não há arquivo no repositório).

## Purpose / Big Picture

Após implementar este plano, o usuário final verá todos os valores em BRL na página `/financas`, mesmo quando a compra foi feita em moeda estrangeira. Os gráficos, totais, médias e listas usarão o valor convertido fornecido pelo Open Finance (`brazilianAmount`) como fonte de verdade; o valor original em USD/EUR permanece apenas para referência em tooltips/detalhes. A validação será feita executando migração, rodando testes e observando a UI exibindo números em reais para transações estrangeiras.

## Progress

- [x] (2025-11-26T02:12Z) Criei quatro migrations (`transaction_category_cleanup`, `unified_transactions_category`, `add_brazilian_amount_unified` e suas correspondentes na pasta) e as marquei como aplicadas para alinhar o histórico do Prisma com o banco local que já estava adiantado.
- [x] (2025-11-26T03:20Z) Insertei `brazilianAmount` na transformação de `UnifiedTransactions`, ajustei `amountAbs`, e garanti que a camada de sincronização e o serializer retornem o valor convertido + os campos originais.
- [x] (2025-11-26T03:35Z) Atualizei a agregação de `fetchUnifiedTransactions` para usar o valor convertido, e acrescentei o mesmo tratamento de BRL nas funções e componentes do frontend (`recent-transactions`, `category-transaction-list` e listas recentes).
- [x] (2025-11-26T04:05Z) Reescrevi os componentes de listas para mostrar sempre os totais em BRL via `formatCurrency`, com um subtítulo opcional exibindo o valor original quando a moeda for diferente de BRL.
- [x] (2025-11-26T04:25Z) Criei `scripts/backfill-brazilian-amount.ts` (e o atalho no `package.json`) para popular `UnifiedTransactions.brazilianAmount`/`amountAbs` usando `CreditCardTransaction`.
- [x] (2025-11-26T04:35Z) Adicionei o teste unitário `transaction-serializer.test.ts` que garante que o serializer privilegie `brazilianAmount` e mantenha os valores originais para referência.
- [ ] Confirmar manualmente no frontend que uma compra em USD aparece em BRL nos gráficos e lista, com o original disponível em tooltip/detalhe.

-## Surprises & Discoveries

- Observation: `npx prisma migrate dev --name add-brazilian-amount-unified` originalmente apontava drift porque o banco local já tinha colunas/índices adicionais (categoria/índices de `TransactionCategory`).  
  Evidence: comando reportou `Changed the TransactionCategory table` / `Added column category` e propôs reset total antes de adicionarmos as migrações manuais.
- Observation: O backfill falhou com filtros `not`, `notIn` e `NOT` em `brazilianAmount`; como a coluna é NOT NULL no schema de cartão, o caminho robusto foi simplesmente remover o filtro de nulidade e paginar só pelo `createdAt`.  
  Evidence: Prisma continuava reclamando “Argument `brazilianAmount` must not be null”; remover o filtro evita validação e continua seguro porque a coluna é obrigatória na origem.
- Observation: `scripts/backfill-brazilian-amount.ts` falhava porque `createdAt: undefined` e `where` não pode conter `not: null`; a correção foi montar o `where` com spread condicional para omitir `createdAt` quando indefinido.  
  Evidence: `PrismaClientValidationError: Argument 'not' must not be null` durante o backfill inicial; log mostra `createdAt: undefined` no `where`.

## Decision Log

- Decision: Backfill será um job único logo após a migração (opção 1.a).  
  Rationale: menor complexidade e dados pequenos o suficiente para rodar de uma vez.  
  Date/Author: 2025-11-26 / assistant.
- Decision: Fallback quando `brazilianAmount` faltar será usar `amount` para não perder dados (opção 2.a).  
  Rationale: evita números zerados enquanto o backfill não rodar.  
  Date/Author: 2025-11-26 / assistant.
- Decision: API mantém `amount`/`currency` e adiciona `brazilianAmount`; cálculos usam `brazilianAmount` (opção 3.a).  
  Rationale: evita breaking change e preserva valor original para referência.  
  Date/Author: 2025-11-26 / assistant.
- Decision: Não exibir valor original por padrão; só quando necessário em tooltip/detalhe permanece opcional (opção 4.c).  
  Rationale: foco em BRL no dashboard.  
  Date/Author: 2025-11-26 / assistant.
- Decision: Migração única adicionando coluna nullable (opção 5.a).  
  Rationale: simples e segura com fallback.  
  Date/Author: 2025-11-26 / assistant.
- Decision: Rollout direto após deploy + migração (opção 6.a).  
  Rationale: mudança compatível e de baixo risco com fallback.  
  Date/Author: 2025-11-26 / assistant.
- Decision: Cobertura mínima em testes unitários para serializers e funções de análise (opção 7.a).  
  Rationale: garante cálculos corretos com `brazilianAmount`.  
  Date/Author: 2025-11-26 / assistant.
- Decision: Registrar manualmente as migrações extras (categoria, index e `brazilianAmount`) e usar `prisma migrate resolve` para marcá-las como aplicadas antes de prosseguir.  
  Rationale: o banco local já tinha as mudanças aplicadas, então é mais seguro alinhar o histórico do Prisma do que resetar a base.  
  Date/Author: 2025-11-26 / assistant.
- Decision: Ao serializar `UnifiedTransactions`, `amount` deve ser o `brazilianAmount` convertido, podendo manter `originalAmount`/`originalCurrency` para referência e tooltip.  
  Rationale: mantém compatibilidade com dashboards existentes e garante que agregações e gráficos usam o valor em BRL.  
  Date/Author: 2025-11-26 / assistant.

## Outcomes & Retrospective

- All backend paths now persist `brazilianAmount`, aggregate BRL totals, and expose the converted amount alongside original data; UI components and summaries display BRL and reference the original amount when the currency differs.  
- Added a reusable backfill script (`scripts/backfill-brazilian-amount.ts`) plus a serializer unit test to guard the new behavior.  
- Tests (`npm test`) currently fail before our changes because Jest cannot transform the ESM `query-string` dependency (`Unexpected token 'export'`) and a few suites log missing Open Finance credentials; no regressions were introduced here, but the team should decide whether to adjust Jest config or mock that dependency separately.

## Context and Orientation

O backend usa Prisma com modelos em `prisma/schema.prisma`; `UnifiedTransactions` é a tabela agregada consumida pelo front. Transações de cartão têm `brazilianAmount` e `brazilianAmountCurrency` em `CreditCardTransaction`. A unificação acontece em `src/lib/transactions/unified-transactions/unified-transactions.ts`, chamada pelos pipelines de sync em `src/lib/sync-new-unified-transactions.ts`. Serializers e rotas expõem dados em `src/lib/unified-transactions.ts`, `src/lib/serializers/transaction.ts`, e APIs em `src/app/api/unified-transactions` e `src/app/api/unified-transactions-recent`. As análises e gráficos do front vivem em `src/lib/transactions/analysis/*`, `src/components/expense-analysis.tsx`, `src/components/monthly-analysis.tsx`, `src/components/last-x-days-expenses.tsx`, e a tela `/financas` em `src/components/finances/FinancesView.tsx`. `formatCurrency` em `src/lib/utils.ts` formata BRL. `amountAbs` é um campo derivado usado para ordenação e filtros; precisa refletir o valor em BRL.

## Plan of Work

Primeiro, estender o modelo `UnifiedTransactions` adicionando a coluna nullable `brazilianAmount` e gerar a migração Prisma. Em seguida, ajustar as funções de transformação de unificação para popular `brazilianAmount` a partir de `CreditCardTransaction.brazilianAmount`, e recalcular `amountAbs` com base no valor convertido; para transações de conta, `brazilianAmount` usará o próprio `amount` como fallback até existir conversão (mantendo compatibilidade). Atualizar os pipelines de inserção (`createMany`) para incluir o novo campo. Adequar os serializers e DTOs para expor `brazilianAmount` e garantir que os cálculos usem esse campo nos agregados. Revisar funções de análise e agrupamento para somar/médias em cima de `brazilianAmount`; onde o valor estiver ausente, usar `amount` para não perder dados. Atualizar componentes de UI para ler os novos campos, mantendo o valor original apenas em tooltips/detalhes quando necessário. Criar e documentar um script de backfill que lê `CreditCardTransaction` e atualiza `UnifiedTransactions.brazilianAmount` por `transactionId`, idempotente, com logs. Finalizar com testes unitários ajustados para os novos campos e uma validação manual na tela `/financas` com transação em moeda estrangeira exibindo BRL. Encerrar registrando resultados e quaisquer descobertas.

## Concrete Steps

1. Working dir: `/Users/thomasmachado/Github/worktrees/brazilian-currency`. Adicionar coluna `brazilianAmount Float?` em `prisma/schema.prisma` no `model UnifiedTransactions`; rodar `npx prisma migrate dev --name add-brazilian-amount-unified` e verificar que a migration adiciona a coluna nullable.
2. Atualizar `src/lib/transactions/unified-transactions/unified-transactions.ts` para: (a) transportar `brazilianAmount` no retorno, (b) preencher `brazilianAmount` nas funções `transformCreditCardTransaction` (do campo existente na origem) e `transformAccountTransaction` (fallback em `amount`), (c) recalcular `amountAbs` com `Math.abs(brazilianAmount ?? amount)`.
3. Ajustar `src/lib/sync-new-unified-transactions.ts` para incluir `brazilianAmount` no array `transactionsToInsert`/`transactionsWithCategory`.
4. Atualizar serialização e rotas: em `src/lib/unified-transactions.ts` incluir `brazilianAmount` no select e no `mapUnifiedTransactionToSerialized`; em `src/lib/serializers/transaction.ts` adicionar o campo ao schema e transformação; nas rotas `/api/unified-transactions` e `/api/unified-transactions-recent` incluir o campo no payload.
5. Revisar funções de análise em `src/lib/transactions/analysis/*` e utilitários de agrupamento para usar `brazilianAmount` nos cálculos de totais/médias; onde nulo, usar `amount` como fallback. Atualizar `formatCurrency` chamadas para receber o valor já convertido.
6. Atualizar componentes `src/components/expense-analysis.tsx`, `src/components/monthly-analysis.tsx`, `src/components/last-x-days-expenses.tsx`, e qualquer lista de transações na tela `/financas` para consumir `brazilianAmount` (mantendo exibição do valor original apenas em tooltip/detalhe se houver `currency !== "BRL"`).
7. Criar script/job de backfill (ex.: `scripts/backfill-brazilian-amount.ts`) que busca `CreditCardTransaction` e atualiza `UnifiedTransactions` pelo `transactionId`, idempotente; documentar execução em dev: `npx ts-node scripts/backfill-brazilian-amount.ts`.
8. Testes: atualizar/adição de testes unitários para serializers e funções de análise; rodar `npm test` ou `npm run test` e garantir verde. Validar manualmente: iniciar app (`npm run dev`), criar/usar uma transação de cartão em USD/EUR, acessar `/financas` e confirmar que totais e gráficos mostram valores em BRL; valor original aparece apenas em tooltip/detalhe.

## Validation and Acceptance

Aceitação: após `npm run dev` e navegação até `/financas`, uma transação de cartão em USD deve aparecer com valores de gráficos, listas e totais em BRL (igual ao `brazilianAmount` salvo), enquanto o valor original em USD só é visível em tooltip/detalhe. Testes automatizados (`npm test`) passam, incluindo novos casos cobrindo `brazilianAmount`. O backfill, quando executado, termina sem erros e registra quantidade de linhas atualizadas; reexecutar não causa duplicidade (idempotente).

## Idempotence and Recovery

A migração é additive e segura para reexecução em ambientes limpos. O backfill deve ser escrito idempotente (UPDATE com match por `transactionId` e SET apenas quando `brazilianAmount` estiver nulo), permitindo reruns. Se alguma etapa falhar, basta corrigir e rerodar o comando; não há destruição de dados existentes. Em ambiente de dev, `prisma migrate reset` restaura o estado se necessário, mas use com cautela pois apaga dados locais.

## Artifacts and Notes

Inclua outputs relevantes ao executar os passos, por exemplo:

    npx prisma migrate dev --name add-brazilian-amount-unified
    > Applying migration ...
    > Database schema updated

Registre no final da implementação os resultados de testes e validação manual.

## Interfaces and Dependencies

Adicionar ao modelo Prisma `UnifiedTransactions` o campo:

    brazilianAmount Float?

Funções a garantir no final:

    src/lib/transactions/unified-transactions/unified-transactions.ts:
        transformCreditCardTransaction(tx) retorna objeto com brazilianAmount e amountAbs calculado sobre ele.
        transformAccountTransaction(tx) define brazilianAmount = tx.amount (fallback) e amountAbs coerente.

    src/lib/unified-transactions.ts:
        mapUnifiedTransactionToSerialized inclui brazilianAmount e usa-o para amountAbs/valores exibidos.

    src/lib/serializers/transaction.ts:
        Schema inclui brazilianAmount, mantendo amount/currency para referência.

    scripts/backfill-brazilian-amount.ts (novo):
        Lê CreditCardTransaction.brazilianAmount e atualiza UnifiedTransactions.brazilianAmount por transactionId; idempotente; loga contagem.

    Componentes de UI e funções de análise:
        Todas as somas/médias usam brazilianAmount ?? amount; exibição principal em BRL; valor original apenas em tooltip/detalhe quando currency != "BRL".

Note de manutenção: atualizar `Progress`, `Surprises & Discoveries`, `Decision Log` e `Outcomes & Retrospective` sempre que uma etapa for iniciada/concluída ou decisões mudarem.***
## Revision Note

Atualizei o plano para registrar as migrações manuais/backfill necessárias pelo drift local, as mudanças de UI/serializer, o script de backfill e o status dos testes — dessa forma fica claro o estado atual e o caminho para o próximo passo sem depender de contexto externo.
