**Plan: Corrigir splits no /admin/financas para refletir o usuário selecionado**

**Goal**

- Garantir que os gastos divididos exibidos em /admin/financas sejam do usuário selecionado no dropdown, não do admin logado.
- Remover o vazamento de splits entre usuários (provável causa atual).

**Assumptions / Defaults**

- O comportamento desejado é: no admin, os splits devem refletir o usuário selecionado.
- Mantemos o mesmo escopo temporal de 6 meses e limites atuais (1–12 meses).
- Nenhuma mudança de UI além do dado correto de splits.

---

### 1) Backend: novo endpoint admin para splits

**File:** src/app/api/admin/user-splits/route.ts

**Add**

- export const dynamic = "force-dynamic";
- GET(request: NextRequest) com:
  - requireAdmin() e resolveTargetUser(searchParams) (mesmo padrão dos demais endpoints admin).
  - Leitura de months com o mesmo clamp do endpoint /api/user-splits.
  - startDate = startOfDay(subMonths(new Date(), months)).
  - prisma.transactionSplit.findMany usando o target user:
    - voidedAt: null
    - participants: { some: { userId: targetUser.id } }
    - group.members: { some: { userId: targetUser.id, status: "ACTIVE" } }
    - unifiedTransaction.transactionDateTime: { gte: startDate }
  - include igual ao endpoint /api/user-splits.
  - Transformação idêntica para UserSplitInfo, com paidByCurrentUser calculado com base no targetUser.id.
  - Retorno { success: true, data: { splits, byTransactionId } }.

**Why**

- Permite obter splits do usuário alvo, sem depender do admin logado.

---

### 2) Cliente API admin: novo helper

**File:** src/lib/api.ts

**Add**

- export const getAdminUserSplits = async (params: { userId: string; months?: number }): Promise<UserSplitsData> => { ... }
- Usar buildAdminEndpoint("/admin/user-splits", buildQueryString({ userId, months })).
- Response interface similar a UserSplitsResponse (reutilizar UserSplitsResponse ou criar AdminUserSplitsResponse idêntica).
- Mesmo tratamento de erro: throw new Error(response.data.error || "Erro ao buscar despesas divididas").

---

### 3) Hook admin para splits

**File:** src/hooks/use-admin-user-splits.ts

**Add**

- export function useAdminUserSplits(userId?: string, months = 6)
  - useQuery com queryKey: ["admin", "user-splits", userId ?? "", months]
  - queryFn: () => getAdminUserSplits({ userId: userId!, months })
  - enabled: !!userId
  - staleTime igual ao useUserSplits (5 min)
  - Retorno com splits, splitsByTransactionId, hasSplits, isLoading, isError, error, refetch.
  - Reusar o mesmo EMPTY_SPLITS_DATA.

---

### 4) Tornar FinancesView injetável para splits

**File:** src/components/finances/FinancesView.tsx

**Change**

- Expandir FinancesViewHooks para incluir useUserSplits.
  - Novo type:
    - type UseUserSplitsHook = (months?: number) => ReturnType<typeof useUserSplits>;
- No defaultHooks, adicionar useUserSplits.
- Desestruturar useUserSplitsHook do conjunto de hooks.
- Substituir chamada direta useUserSplits() por useUserSplitsHook().

**Why**

- Permite que a versão admin injete o hook correto sem alterar o resto da UI.

---

### 5) Injetar hook admin na tela admin

**File:** src/hooks/use-admin-finances-hooks.ts

**Change**

- Importar useAdminUserSplits.
- Incluir no retorno:
  - useUserSplits: () => useAdminUserSplits(selectedUserId)

**Result**

- /admin/financas passa a usar splits do usuário selecionado.

---

### 6) Testes

**File:** src/app/api/admin/user-splits/route.test.ts

**Add tests**

1. Retorna erro de admin
   - Mock requireAdmin para devolver { error: NextResponse(...) }
   - Esperar status correspondente.

2. Usa target user
   - Mock requireAdmin com admin válido
   - Mock resolveTargetUser retornando { user: { id: "user-target" } }
   - Mock prisma.transactionSplit.findMany para retornar splits base.
   - Assert:
     - findMany chamado com participants.some.userId === "user-target"
     - Resposta success: true
     - byTransactionId construído corretamente
     - Mesmos filtros de validação (credit/debit + amount) do endpoint original.

**Optional**

- Se quiser, duplicar os casos de split inválido (crédito/amount NaN) usando os mesmos padrões do teste de /api/user-splits.

---

### 7) Verificação manual (pós-implementação)

- Login admin via /demo-login.
- Ir em /admin/financas.
- Selecionar um usuário conhecido sem splits.
- Confirmar que:
  - A aba “Divididos” mostra “Nenhum gasto dividido”.
  - Network request para /api/admin/user-splits?userId=... ocorre.
- Trocar para um usuário com splits e confirmar que os dados batem.

---

**Acceptance Criteria**

- Splits exibidos em /admin/financas refletem sempre o usuário selecionado.
- Nenhum split do admin logado aparece para usuários sem splits.
- Requests do admin usam /api/admin/user-splits com userId.
- Testes do endpoint admin cobrem o filtro por usuário e o formato de saída.
