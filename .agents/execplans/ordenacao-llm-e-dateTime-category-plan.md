# Ajustar ordenação do /api/llm-data e remover fallback de data em CategoryTransactionList

Este ExecPlan segue `.agents/PLANS.md` e deve ser mantido como documento vivo.

## Purpose / Big Picture

Garantir consistência na ordenação das transações retornadas pelo endpoint `/api/llm-data` (ordenar pelo mesmo campo usado no filtro: `transactionDate`) e simplificar a UI de categorias removendo o fallback desnecessário para `transactionDateTime`, assumindo `dateTime` sempre presente. Resultado esperado: lista do assistente/chat ordenada pela data de competência e componente `CategoryTransactionList` com contrato de dados mais claro.

## Progress

- [x] (2025-12-07 16:20Z) Confirmados campos: filtro usa `transactionDate`, ordenação usava `transactionDateTime`.
- [x] (2025-12-07 16:25Z) `orderBy` ajustado para `transactionDate desc` com tie-break em `transactionDateTime desc` em `/api/llm-data`.
- [x] (2025-12-07 16:30Z) `CategoryTransaction.dateTime` tornado obrigatório; fallback removido em `getTransactionDate`.
- [x] (2025-12-07 16:35Z) Normalização em `use-category-transactions` garante `dateTime` sempre preenchido.
- [x] (2025-12-07 16:45Z) Teste de rota atualizado para verificar `orderBy`; novo teste para `normalizeCategoryTransaction` cobrindo `dateTime` sempre presente.
- [ ] (todo) Rodar lint; testes direcionados executados (passaram).

## Surprises & Discoveries

- Nenhuma surpresa técnica; para testar `normalizeCategoryTransaction` foi necessário mockar `query-string` (ESM) para evitar erro de parsing em Jest.

## Decision Log

- Decision: Manter `transactionDateTime` no payload apenas como tie-break e dado auxiliar; ordenação principal passa a ser `transactionDate`. Rationale: manter consistência com filtro e ainda ter estabilidade quando houver horários diferentes na mesma data. Date/Author: 2025-12-07 / Codex.

## Outcomes & Retrospective

- Preencher ao concluir.

## Context and Orientation

Endpoint alvo: `src/app/api/llm-data/route.ts` filtra por `transactionDate` (último mês) e ordena por `transactionDateTime`. UI alvo: `src/components/category-transaction-list.tsx` usa `getTransactionDate` com fallback para `transactionDateTime`; normalização em `src/hooks/use-category-transactions.ts` popula `dateTime` a partir de `dateTime` | `transactionDate` | `transactionDateTime`. Assumimos que, após unificação, `dateTime` sempre estará presente para este fluxo.

## Plan of Work

1. No endpoint `/api/llm-data`, trocar `orderBy` para `transactionDate` mantendo `desc`, garantindo que filtro e ordenação usem o mesmo campo. Confirmar se há necessidade de tie-break (pode manter `transactionDateTime` como segundo critério se quiser estabilidade).
2. Em `use-category-transactions.ts`, ajustar `CategoryTransaction` para que `dateTime` seja obrigatório (não nulo) e garantir na função `normalizeCategoryTransaction` que esse campo sempre vem populado (usar priorização já existente, mas remover `null`).
3. Em `category-transaction-list.tsx`, simplificar `getTransactionDate` removendo fallback para `transactionDateTime` (assumir `dateTime` sempre definido) e lidar apenas com `Date | string` válido.
4. Testes: criar ou atualizar teste do endpoint `/api/llm-data` verificando que a ordenação usa `transactionDate` (ex.: duas transações com `transactionDate` diferentes mas `transactionDateTime` invertidos). Adicionar teste unitário simples para `getTransactionDate`/normalização garantindo que com `dateTime` preenchido não há fallback.
5. Rodar `npm run test` e, se aplicável, `npm run lint`; registrar resultados nas seções de progresso e descobertas.

## Concrete Steps

- Editar `src/app/api/llm-data/route.ts`: ajustar `orderBy` para `transactionDate` (opcional: secundário por `transactionDateTime`).
- Editar `src/hooks/use-category-transactions.ts`: tornar `dateTime` obrigatório, ajustar normalização para nunca retornar `null` neste campo.
- Editar `src/components/category-transaction-list.tsx`: remover fallback para `transactionDateTime` em `getTransactionDate`.
- Testes: adicionar caso em `src/app/api/llm-data/__tests__/route.test.ts` cobrindo ordenação por `transactionDate`; adicionar teste para função de data (pode ser novo arquivo em `src/components/__tests__/category-transaction-list.test.ts` ou similar) assegurando que `dateTime` é usado diretamente.
- Comandos: `npm run test`; opcionalmente `npm run lint` se tempo permitir.

## Validation and Acceptance

- Endpoint `/api/llm-data` retorna lista ordenada por `transactionDate` (verificar no teste adicionando dois registros com `transactionDate` distintos e `transactionDateTime` invertidos). Campos e agregados continuam corretos.
- `CategoryTransactionList` funciona com `dateTime` obrigatório; testes de util/data passam; sem fallback para `transactionDateTime` e sem regressão de rendering.

## Idempotence and Recovery

- Mudança de `orderBy` é idempotente; pode ser revertida ajustando o campo. Normalização garantindo `dateTime` impede `null`; se surgir caso sem data, reverter ou adicionar fallback documentado. Testes novos são seguros e podem ser removidos se necessário.

## Artifacts and Notes

- Registrar saídas de testes e decisões sobre tie-break na ordenação se adicionados.

## Interfaces and Dependencies

- Endpoint permanece em Next.js API route; usa Prisma para `unifiedTransactions`. `CategoryTransaction` passa a exigir `dateTime: Date | string`. Funções de data no componente assumem entrada definida.
