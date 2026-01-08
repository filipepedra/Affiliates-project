# Objetivo

Refatorar `src/app/admin/analytics/page.tsx` (≈743 linhas) para melhorar manutenibilidade e testabilidade, extraindo componentes de UI e a função de negócio `buildCategoryAnalytics` para módulos dedicados sem alterar comportamento funcional.

# Escopo

- Incluído: separação de componentes/pedacinhos de UI, mover lógica pura para `lib`, ajustar imports e tipos, cobertura de testes unitários para a lógica de analytics.
- Não incluído: mudanças visuais ou de UX, alterações de dados vindos das APIs, otimizações de performance além da reorganização.

# Plano de Ação

1. Levantamento e corte
   - Mapear responsabilidades atuais no arquivo (página, subcomponentes, helpers) e listar dependências/props de cada bloco para orientar extração.
2. Extrair lógica de negócio
   - Mover `buildCategoryAnalytics` (e tipos associados) para `src/lib/analytics/category-analytics.ts`.
   - Ajustar imports no page para usar o novo módulo; garantir exportação de tipos úteis aos componentes.
   - Criar testes unitários do helper em `src/lib/analytics/__tests__/category-analytics.test.ts`.
3. Extrair componentes de UI
   - Criar pasta `src/components/admin/analytics/` e mover subcomponentes (ex.: `SummaryCard`, `CategoryMonthlyDistributionTable`, `CategoryMonthlyTable`, `VariationTable`, `InvestmentsTable`, `EntryTransactionsSection` ou equivalentes).
   - Definir props enxutas e reutilizáveis; manter estilos/classe existentes.
   - Atualizar o page para importar os novos componentes.
4. Limpeza e tipagem
   - Remover código morto/duplicado gerado pela extração, garantir que hooks/custom utils continuem localizados corretamente.
   - Rodar `npm run lint` e `npm run format` para alinhar estilo e checar erros.
5. Validação
   - Rodar testes unitários (`npm run test` focando no novo helper).
   - Sanity check manual da página `/admin/analytics` no dev: carregar dados, tabelas/cards renderizados, variações e gráficos ok.

# Riscos / Mitigações

- Ruptura de imports ou caminhos após mover funções/componentes → checar compilação e rodar lint/test.
- Mudança involuntária de comportamento (ex.: formatação numérica) ao extrair componentes → comparar snapshot visual/manual antes/depois; evitar alterações de lógica.
- Cobertura de tipos insuficiente ao mover helpers → manter/exportar tipos explícitos do módulo `lib/analytics`.

# Entregáveis

- Arquivo `page.tsx` enxuto (page wiring).
- Novos módulos em `src/lib/analytics/` com testes.
- Componentes extraídos em `src/components/admin/analytics/`.
- Passagem nos comandos `npm run lint`, `npm run format`, `npm run test`.
