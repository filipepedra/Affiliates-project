# Plan from Issue #186

# Plano: Investigar e corrigir lista incompleta de splits com pagina��o

## Objetivo (curto)

Implementar pagina��o/infinite scroll na lista de gastos do grupo e garantir que a sele��o de transa��es eleg�veis continue correta (sem permitir re-dividir transa��es j� divididas), mesmo com pagina��o.

## Contexto atual (o que descobri)

- `GET /api/transaction-splits` tem pagina��o com `limit` (default 20) e `cursor`.
- `useTransactionSplits`/`getTransactionSplits` n�o usam pagina��o; a UI assume lista completa.
- Na tela `src/app/dividir-gastos/[groupId]/gastos/page.tsx`, a elegibilidade das transa��es � filtrada usando **todos** os splits carregados. Com pagina��o, isso pode permitir re-split de transa��es j� divididas (e gerar erro `splitExists`).

## Decis�es fechadas

- Implementar pagina��o/infinite scroll na lista de splits do grupo.
- Adicionar um caminho leve para obter **IDs de transa��es j� divididas** (para filtrar eleg�veis), limitado aos �ltimos 30 dias (mesma janela usada na tela).

---

## Mudan�as principais (alto n�vel)

- **API**: estender `GET /api/transaction-splits` para suportar:
  - `limit`, `cursor` (j� existem)
  - `days` (filtro por data da transa��o)
  - `view=ids` (retornar payload m�nimo para filtros)
- **Client API** (`src/lib/api.ts`):
  - `getTransactionSplits` passa a retornar `data + pagination`.
  - novo helper `getTransactionSplitIds` (ou similar) para usar `view=ids` + `days=30`.
- **Hooks**:
  - substituir `useTransactionSplits` por `useInfiniteQuery` (ex.: `useTransactionSplitsInfinite`) com `fetchNextPage`.
  - criar `useTransactionSplitIds` para a filtragem de eleg�veis.
- **UI** (`src/app/dividir-gastos/[groupId]/gastos/page.tsx`):
  - Renderizar lista combinando p�ginas.
  - Adicionar bot�o �Carregar mais� (infinite scroll manual).
  - Atualizar filtro de eleg�veis para usar IDs completos dos splits (query separada).

---

## Detalhes de implementa��o

### 1) API: `GET /api/transaction-splits`

**Arquivo:** `src/app/api/transaction-splits/route.ts`

- **Entrada adicional:**
  - `days?: number` (ex.: `?days=30`)
  - `view?: "full" | "ids"` (default `full`)
- **Filtro por data** (quando `days` presente):
  - `unifiedTransaction.transactionDateTime >= now - days`
- **Resposta por view:**
  - `view=full`: mant�m `include` atual (group, participants, unifiedTransaction).
  - `view=ids`: usar `select` m�nimo:
    - `id`, `unifiedTransactionId`, `unifiedTransaction.transactionDateTime`
- **Pagina��o** permanece igual:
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
    - pagina todas as p�ginas at� `hasMore=false`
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
  - adicionar bot�o �Carregar mais� no fim da lista
- **Eleg�veis**:
  - substituir `splitTransactionIds` baseado em `groupSplits` pela query de IDs completa:
    - `const splitTransactionIds = useMemo(() => splitIdsSet, [splitIdsSet])`
  - manter l�gica de 30 dias para eleg�veis (`useEligibleUnifiedTransactions(30)`)

---

## Casos de teste e cen�rios

### Testes unit�rios/integrados

- `src/app/api/transaction-splits/route.test.ts`
  - **Novo teste**: `view=ids` retorna payload m�nimo.
  - **Novo teste**: `days` filtra corretamente (criar splits fora do per�odo).
  - **Novo teste**: pagina��o retorna `hasMore`, `nextCursor` e ordena��o correta entre p�ginas.

### Cen�rios manuais

1. Grupo com **>20 splits**:
   - Primeiro load mostra 20.
   - �Carregar mais� carrega o restante.
2. Transa��o j� dividida n�o aparece na lista de eleg�veis (mesmo se split estiver numa p�gina n�o carregada).
3. Splits fora de 30 dias continuam na lista de splits (sem filtro), mas n�o afetam a elegibilidade.

---

## Suposi��es

- A expectativa � **paginar** a lista, n�o carregar tudo de uma vez.
- A elegibilidade deve continuar restrita aos **�ltimos 30 dias**, como j� acontece na tela.
- N�o h� necessidade de atualizar outras telas (ex.: finan�as pessoais) neste ajuste.

---

## Pr�ximos passos (para implementa��o)

1. Ajustar API com `view` + `days` e atualizar testes.
2. Atualizar `getTransactionSplits` e criar `getTransactionSplitIds`.
3. Refatorar hook para pagina��o.
4. Atualizar UI com bot�o �Carregar mais� e filtro correto de eleg�veis.
5. Rodar testes `npm run test` focando nos novos casos.
