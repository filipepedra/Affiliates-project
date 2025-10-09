<!-- e9581b0c-c6b6-41ff-9210-5b255ab34215 6d7c1951-08cc-4d19-9583-a636015cfa5b -->

# Implementar Dados Dinâmicos de UnifiedTransactions

## 1. Criar API endpoint para UnifiedTransactions filtradas

Criar endpoint `GET /api/unified-transactions` em `src/app/api/unified-transactions/route.ts`:

- Filtrar por `userId` (usuário autenticado)
- Filtrar por `sameHolder=false`, `isBillPayment=false`, `isInvestment=false`
- Filtrar por `creditDebitType` (DEBITO ou CREDITO via query param)
- Filtrar por data: últimos 6 meses (mês atual + 5 anteriores)
- Agrupar por `monthYear` e `category`
- Retornar: soma de valores por mês, soma por categoria por mês, e total geral por categoria

## 2. Criar mapeamento de categorias (temporário)

Criar `src/lib/category-mapping.ts`:

- Objeto `CATEGORY_NAME_MAPPING` que normaliza nomes do banco para nomes de exibição
- Incluir comentário destacado: `// TODO: REMOVER após migração do banco - normalização temporária de nomes`
- Mapear apenas inconsistências reais:
- "Cashback e rewards" → "Cashback e pontos"
- "Transferências recebidas" → "Transferências"
- "Transferências não categorizadas" → "Transferências"
- Função helper `normalizeCategoryName(dbName: string): string`

Atualizar CategoryList hardcoded:

- Trocar categoria "Lazer" por "Lazer e cultura" para coincidir com o banco

## 3. Criar hook customizado para dados unificados

Criar `src/hooks/use-unified-transactions.ts`:

- Usar React Query para fetch do endpoint
- Receber parâmetro `type: "expenses" | "income"`
- Aplicar normalização de categorias usando `normalizeCategoryName` antes de processar
- Retornar dados processados: monthlyTotals, categoriesByMonth, overallCategories

## 4. Atualizar MonthlyExpenses para barras clicáveis

Modificar `src/components/monthly-expenses.tsx`:

- Adicionar estado `selectedMonthIndex` (default: índice do mês atual = 5)
- Adicionar prop `onMonthSelect?: (monthIndex: number, monthData: any) => void`
- Adicionar prop `selectedMonth?: number`
- Modificar `<Bar>` para incluir onClick handler
- Atualizar cores das células: `hsl(var(--primary))` para selecionado, `hsl(var(--secondary))` para não selecionados
- Calcular e exibir valor total do mês selecionado no footer direito (substituir texto estático)
- Manter média mensal no footer esquerdo

## 5. Atualizar CategoryList para dados dinâmicos

Modificar `src/components/category-list.tsx`:

- Adicionar prop `categories?: Array<{name: string, value: number, percentage: number}>`
- Se `categories` fornecido, usar dados dinâmicos; senão, usar hardcoded
- Manter mapeamento de ícones e cores baseado no nome normalizado da categoria
- Mostrar apenas categorias que existem nos dados (sem categorias com R$0,00)
- Ordenar por valor decrescente

## 6. Integrar tudo em /financas

Modificar `src/app/financas/page.tsx`:

- Substituir `useAllTransactions` por `useUnifiedTransactions` (manter ambos temporariamente para outras views)
- Adicionar estados `selectedExpenseMonth` e `selectedIncomeMonth` (default: 5 = mês atual)
- Para view "financas":
- Passar dados de gastos para MonthlyExpenses com callback onMonthSelect
- Ao clicar em barra, atualizar `selectedExpenseMonth`
- Passar categorias do mês selecionado para CategoryList
- Para view "ganhos":
- Passar dados de entradas para MonthlyExpenses com callback onMonthSelect
- Ao clicar em barra, atualizar `selectedIncomeMonth`
- Passar categorias do mês selecionado para CategoryList

## Arquivos a criar/modificar:

- `src/lib/category-mapping.ts` (criar - TEMPORÁRIO)
- `src/app/api/unified-transactions/route.ts` (criar)
- `src/hooks/use-unified-transactions.ts` (criar)
- `src/components/monthly-expenses.tsx` (atualizar)
- `src/components/category-list.tsx` (atualizar - hardcoded + dinâmico)
- `src/app/financas/page.tsx` (atualizar)

### To-dos

- [ ] Criar endpoint GET /api/unified-transactions com filtros e agrupamentos
- [ ] Criar hook useUnifiedTransactions para fetch e processamento de dados
- [ ] Implementar barras clicáveis e estados de seleção no MonthlyExpenses
- [ ] Tornar CategoryList dinâmico com dados reais ou fallback hardcoded
- [ ] Integrar useUnifiedTransactions e estados de seleção na página /financas
