# Corrigir datas das parcelas na API unified-transactions (usar transactionDate/billPostDate)

Este ExecPlan é um documento vivo. As seções `Progress`, `Surprises & Discoveries`, `Decision Log` e `Outcomes & Retrospective` devem ser mantidas atualizadas conforme o trabalho avança. Mantenha este plano conforme .agents/PLANS.md.

## Purpose / Big Picture

Usuários esperam que cada parcela de cartão (paymentType "A_PRAZO") apareça no mês em que ela é realmente faturada no cartão, não no mês da compra. O pipeline de unificação já calcula a data correta de faturamento (`transactionDate` e `monthYear` derivadas de `billPostDate`), mas a API `/api/unified-transactions` e o serializer ainda retornam e agrupam dados por `transactionDateTime` (data da compra), então as parcelas se acumulam no mês da compra. Depois desta mudança, a API vai filtrar, ordenar, agrupar e serializar usando `transactionDate`/`monthYear`, e a UI de Finanças (e hooks) vai mostrar parcelas no mês de faturamento sem mudanças na UI.

## Progress

- [x] (2025-12-02 20:30Z) Esboçado ExecPlan descrevendo problema e comportamento alvo.
- [ ] Atualizar seleção, ordenação, agrupamento e serialização no backend para usar `transactionDate`/`monthYear`.
- [ ] Adicionar/ajustar testes para provar que parcelas caem nos meses de faturamento em summary e transactions.
- [ ] Rodar lint/testes, validar respostas da API e documentar resultados.

## Surprises & Discoveries

- Observação: (preencher) Registrar comportamento inesperado ou dependência ao iniciar a implementação.
  Evidência: (preencher)

## Decision Log

- Decisão: Ancorar todos os filtros/ordenações/agrupamentos da API unified-transactions em `transactionDate`/`monthYear`, e serializar `dateTime` a partir de `transactionDate` para que clientes consumam dados no mês de faturamento. Manter `transactionDateTime` apenas para auditoria/metadados.
  Racional: `transactionDate` já está normalizado com `billPostDate` para parcelas; reutilizá-lo ponta a ponta corrige o mês sem mudar a UI.
  Data/Autor: 2025-12-02 (Codex)

## Outcomes & Retrospective

A preencher após validação com resultados de testes e eventuais lacunas.

## Context and Orientation

- O transformador de unificação está em `src/lib/transactions/unified-transactions/unified-transactions.ts`. Ele calcula `transactionDate` e `monthYear` (ex.: via `getTransactionDate`) e já desloca parcelas (paymentType "A_PRAZO") para `billPostDate`. Também guarda o timestamp original da compra em `transactionDateTime`.
- A agregação da API e o serializer estão em `src/lib/unified-transactions.ts`. Hoje selecionam, filtram, ordenam e agrupam usando `transactionDateTime`, e `mapUnifiedTransactionToSerialized` emite `dateTime` a partir de `transactionDateTime`. Também constroem resumos mensais usando `monthYear`, mas ainda filtram/serializam pela data de compra.
- A UI de Finanças e hooks (`src/components/finances/FinancesView.tsx`, `src/hooks/unified-transactions-shared.ts`) consomem o payload da API. Quando a API usar `transactionDate` para `dateTime` e filtro, a UI mostrará parcelas no mês faturado naturalmente.
- Endpoints relacionados: `/api/unified-transactions` (views: `summary`, `transactions` etc.) e `/api/unified-transactions-recent` reutilizam o mesmo helper/serializer em `src/lib/unified-transactions.ts`.

## Plan of Work

Descrever edições de modo concreto para que um iniciante siga:

1) Alinhar seleção e filtro do backend às datas de faturamento  
Editar `src/lib/unified-transactions.ts`: atualizar blocos Prisma `select` para incluir `transactionDate`/`monthYear` onde faltar. Trocar qualquer janela de filtro (`gte`, `lte`) e ordenação hoje em `transactionDateTime` para usar `transactionDate`. Garantir que a lógica de agrupamento/aggregação de `monthlyTotals` e `categoriesByMonth` use `monthYear` de forma consistente e não dependa da data de compra. Manter `transactionDateTime` apenas como referência ou legado se realmente necessário, mas sem conduzir a lógica.

2) Corrigir payload do serializer  
Em `mapUnifiedTransactionToSerialized` (mesmo arquivo), definir o campo `dateTime` emitido a partir de `transactionDate` (e garantir normalização para string ISO se necessário). Se consumidores precisarem do timestamp bruto de compra, incluir sob um campo distinto (ex.: `purchaseDateTime`) somente se já existir; caso contrário, omitir para evitar quebrar schemas. Confirmar que DTO/schemas nesse módulo seguem alinhados.

3) Ajustar endpoint de recentes, se aplicável  
Revisar o uso dos helpers compartilhados em `/api/unified-transactions-recent`; se ele consultar/serializar com `transactionDateTime`, trocar para `transactionDate` para manter consistência em todas as superfícies (listas recentes, chatbot, assistente). Manter ordenação pela data de faturamento.

4) Testes  
Adicionar ou ajustar testes próximos aos helpers de backend: preferir testes colocalizados em `src/lib/__tests__/` ou novos ao lado de `src/lib/unified-transactions.ts`. Criar fixtures com paymentType "A_PRAZO" em que `billPostDate` caia no mês seguinte. Provar que:  
  - A view `summary` coloca parcelas no mês de faturamento.  
  - A view `transactions` retorna parcelas com `dateTime` no mês de faturamento e respeita ordenação por `transactionDate`.  
  - Um caso de controle (não parcelado) continua usando a data de compra.  
Usar Jest (`npm run test -- src/lib/<testfile>.test.ts`) e mocks do Prisma se necessário.

5) Validação/checagem manual  
Rodar a API localmente (`npm run dev` na raiz) e chamar `/api/unified-transactions?view=transactions` e `?view=summary` com um usuário de teste contendo uma compra parcelada que cruza meses. Confirmar que cada parcela cai no mês de faturamento (ex.: compra em 2025-11-10, `billPostDate` 2025-12-05 → aparece no bucket de dezembro). Capturar pequenos trechos de resposta em `Artifacts and Notes`.

6) Documentar resultados  
Atualizar `Progress`, `Surprises & Discoveries`, `Decision Log` e `Outcomes & Retrospective` com resultados, datas e follow-ups (ex.: adição de índice).

## Concrete Steps

- Diretório de trabalho: raiz do repositório.  
- Após as edições, rodar lint:  
    npm run lint  
- Rodar testes focados (ajuste o caminho se criar novo teste):  
    npm run test -- src/lib/unified-transactions*.test.ts  
  Se adicionar novos testes em outro lugar, especifique os comandos de forma similar.  
- Para checagem manual da API (depois de `npm run dev`): usar curl ou navegador em `/api/unified-transactions?view=transactions` e `?view=summary`, garantindo que parcelas caiam nos meses de faturamento.

## Validation and Acceptance

A mudança é aceitável quando:  
- `/api/unified-transactions` usa `transactionDate`/`monthYear` para filtrar, ordenar, agrupar e serializar.  
- Uma parcela com `billPostDate` em mês futuro aparece naquele mês em `summary` e `transactions`; transações não parceladas permanecem ancoradas na data de compra.  
- Testes cobrindo isso passam.  
- Checagens manuais confirmam que payloads refletem o mês de faturamento e ordenam por `transactionDate`.

## Idempotence and Recovery

As edições são apenas de código; rerrodar lint/testes é seguro. Se testes ou checagens da API mostrarem divergência, revalide se ainda há comparações com `transactionDateTime` em `src/lib/unified-transactions.ts` ou endpoints relacionados. Não há migrações porque `transactionDate`/`monthYear` já existem no schema.

## Artifacts and Notes

Reserve esta seção para pequenos trechos (lint/test output, respostas de API) quando coletados. Mantenha os snippets concisos e focados em posicionamento de parcelas e campos de data usados.

## Interfaces and Dependencies

- Arquivos principais: `src/lib/unified-transactions.ts` (seleção, filtros, agregações, serializer) e `src/lib/transactions/unified-transactions/unified-transactions.ts` (fonte de `transactionDate`/`monthYear`).  
- Campos de dados: usar `transactionDate` (data já ajustada ao faturamento), `monthYear` (string de período formatada), manter `transactionDateTime` apenas como metadado auxiliar.  
- Testes: Jest via `npm run test`; reutilizar utilidades/mocks existentes em `src/lib/__tests__/` ou criar novos ao lado do módulo.  
- Sem novas libs externas; reutilizar Prisma e utilidades de serializer já presentes no repo.
