# Plan from Issue #186

# Plano: Investigar e corrigir lista incompleta de splits com paginação

## Objetivo (curto)
Implementar paginação/infinite scroll na lista de gastos do grupo e garantir que a seleção de transações elegíveis continue correta (sem permitir re-dividir transações já divididas), mesmo com paginação.

## Contexto atual (o que descobri)
- `GET /api/transaction-splits` tem paginação com `limit` (default 20) e `cursor`.
- `useTransactionSplits`/`getTransactionSplits` não usam paginação; a UI assume lista completa.
- Na tela `src/app/dividir-gastos/[groupId]/gastos/page.tsx`, a elegibilidade das transações é filtrada usando **todos** os splits carregados. Com paginação, isso pode permitir re-split de transações já divididas (e gerar erro `splitExists`).

## Decisões fechadas
- Implementar paginação/infinite scroll na lista de splits do grupo.
- Adicionar um caminho leve para obter **IDs de transações já divididas** (para filtrar elegíveis), limitado aos últimos 30 dias (mesma janela usada na tela).

---

## Mudanças principais (alto nível)
- **API**: estender `GET /api/transaction-splits` para suportar:
  - `limit`, `cursor` (já existem)
  - `days` (filtro por data da transação)
  - `view=ids` (retornar payload mínimo para filtros)
- **Client API** (`src/lib/api.ts`):
  - `getTransactionSplits` passa a retornar `data + pagination`.
  - novo helper `getTransactionSplitIds` (ou similar) para usar `view=ids` + `days=30`.
- **Hooks**:
  - substituir `useTransactionSplits` por `useInfiniteQuery` (ex.: `useTransactionSplitsInfinite`) com `fetchNextPage`.
  - criar `useTransactionSplitIds` para a filtragem de elegíveis.
- **UI** (`src/app/dividir-gastos/[groupId]/gastos/page.tsx`):
  - Renderizar lista combinando páginas.
  - Adicionar botão “Carregar mais” (infinite scroll manual).
  - Atualizar filtro de elegíveis para usar IDs completos dos splits (query separada).

---

## Detalhes de implementação

### 1) API: `GET /api/transaction-splits`
**Arquivo:** `src/app/api/transaction-splits/route.ts`

- **Entrada adicional:**
  - `days?: number` (ex.: `?days=30`)
  - `view?: "full" | "ids"` (default `full`)
- **Filtro por data** (quando `days` presente):
  - `unifiedTransaction.transactionDateTime >= now - days`
- **Resposta por view:**
  - `view=full`: mantém `include` atual (group, participants, unifiedTransaction).
  - `view=ids`: usar `select` mínimo:
    - `id`, `unifiedTransactionId`, `unifiedTransaction.transactionDateTime`
- **Paginação** permanece igual:
  - `limit`, `cursor`, `nextCursor`, `hasMore`.

**Assinaturas/Tipos novos:**
- `TransactionSplitsResponse` passa a incluir `pagination`.

### 2) Client API
**Arquivo:** `src/lib/api.ts`

- **Atualizar**:
  - `getTransactionSplits(groupId, params?: { limit?: number; cursor?: string })`
  - Retornar `{ data, pagination }`
- **Adicionar**:
  - `getTransactionSplitIds(groupId, days=30)`:
    - usa `view=ids`
    - pagina todas as páginas até `hasMore=false`
    - retorna `Set<string>` ou array de `unifiedTransactionId`

### 3) Hooks
**Arquivos:** `src/hooks/use-transaction-splits.ts` (refactor ou novo), novo hook

- **Novo** `useTransactionSplitsInfinite(groupId)`:
  - `useInfiniteQuery`
  - `getNextPageParam` usa `pagination.nextCursor`
  - Retorna `splits` flatten + `hasMore` + `fetchNextPage`
- **Novo** `useTransactionSplitIds(groupId, days=30)`:
  - `useQuery`
  - Retorna `splitTransactionIds` (Set)

### 4) UI
**Arquivo:** `src/app/dividir-gastos/[groupId]/gastos/page.tsx`

- **Lista de splits**:
  - usar `splits` flatten do hook infinito
  - adicionar botão “Carregar mais” no fim da lista
- **Elegíveis**:
  - substituir `splitTransactionIds` baseado em `groupSplits` pela query de IDs completa:
    - `const splitTransactionIds = useMemo(() => splitIdsSet, [splitIdsSet])`
  - manter lógica de 30 dias para elegíveis (`useEligibleUnifiedTransactions(30)`)

---

## Casos de teste e cenários

### Testes unitários/integrados
- `src/app/api/transaction-splits/route.test.ts`
  - **Novo teste**: `view=ids` retorna payload mínimo.
  - **Novo teste**: `days` filtra corretamente (criar splits fora do período).
  - **Novo teste**: paginação retorna `hasMore`, `nextCursor` e ordenação correta entre páginas.

### Cenários manuais
1. Grupo com **>20 splits**:
   - Primeiro load mostra 20.
   - “Carregar mais” carrega o restante.
2. Transação já dividida não aparece na lista de elegíveis (mesmo se split estiver numa página não carregada).
3. Splits fora de 30 dias continuam na lista de splits (sem filtro), mas não afetam a elegibilidade.

---

## Suposições
- A expectativa é **paginar** a lista, não carregar tudo de uma vez.
- A elegibilidade deve continuar restrita aos **últimos 30 dias**, como já acontece na tela.
- Não há necessidade de atualizar outras telas (ex.: finanças pessoais) neste ajuste.

---

## Próximos passos (para implementação)
1. Ajustar API com `view` + `days` e atualizar testes.
2. Atualizar `getTransactionSplits` e criar `getTransactionSplitIds`.
3. Refatorar hook para paginação.
4. Atualizar UI com botão “Carregar mais” e filtro correto de elegíveis.
5. Rodar testes `npm run test` focando nos novos casos.
