# Spec: Tela Admin de Análises Financeiras

## Visão geral
- Criar um painel simples dentro do admin informando os principais indicadores de despesas dos usuários.
- Permitir escolher rapidamente o usuário-alvo e entregar métricas calculadas automaticamente com base nas transações unificadas.

## Métricas exibidas
- **Gasto total (últimos 6 meses)**: soma de todas as despesas consolidadas do período.
- **Gasto por categoria**: ranking com participação de cada categoria no total.
- **Gasto médio por categoria**: média mensal das categorias para facilitar comparação entre categorias.
- **Maiores variações**: diferenças entre o último mês e a média histórica por categoria (valores absolutos e percentuais).

## Plano de implementação
- [x] Selecionar usuário alvo diretamente do painel admin (reutilizando `useAdminUsers`).
- [x] Reaproveitar `useAdminUnifiedTransactions("expenses")` para carregar os dados agregados das categorias.
- [x] Calcular métricas derivadas no front (totais, médias, variações) e exibir em cards + tabelas.
- [x] Disponibilizar a nova rota `/admin/analytics` na listagem de ferramentas admin.
- [ ] Evoluções futuras: permitir filtros por período customizado e exportação dos dados em CSV.
