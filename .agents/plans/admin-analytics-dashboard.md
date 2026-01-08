# ExecPlan — Dashboard de Análises Admin (documentação do que foi feito)

## Objetivo

Entregar a página `/admin/analytics` exibindo métricas de despesas, variações e investimentos por usuário admin, calculadas a partir dos dados unificados de transações.

## Escopo realizado

- Página React/Next com seleção de usuário, cards de resumo, tabelas de distribuição mensal, variações (absolutas e percentuais), entradas consideradas e investimentos.
- Cálculo de métricas por categoria nos últimos 6 meses via helper `buildCategoryAnalytics`.
- Estrutura de loading/skeleton e mensagens vazias/erro para estados de dados.

## Divisão de responsabilidades

- UI principal: `src/app/admin/analytics/page.tsx` (coordena hooks, props e layout).
- Componentes extraídos: `src/components/admin/analytics/*` (SummaryCard, tabelas, variações, entradas, investimentos, skeleton).
- Lógica de negócio: `src/lib/analytics/category-analytics.ts` (gera métricas por categoria).

## Sequência executada

1. Criar helper `buildCategoryAnalytics` com tipos dedicados para sumarizar categorias e variações.
2. Implementar página `/admin/analytics` consumindo hooks de usuários, despesas, investimentos e entradas.
3. Extrair componentes de UI reutilizáveis (cards, tabelas, skeleton, seção de entradas) para pasta dedicada.
4. Lidar com estados de carregamento, erro e ausência de dados; aplicar formatação monetária.

## Validação efetuada

- Teste unitário do helper em `src/lib/analytics/__tests__/category-analytics.test.ts`.
- Sanity check manual da página confirmando carregamento e exibição dos blocos (usuário informado pelo revisor).

## Riscos e próximos passos

- Dados novos sem histórico aparecem com variação percentual nula (pode requerer tratamento de “categoria nova” se necessário).
- Caso o volume cresça, considerar otimizar mapeamento de períodos e adicionar testes de integração da página.
