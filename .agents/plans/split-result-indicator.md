**Plano: Indicador de saldos em /dividir-gastos alinhado ao Figma**

**Objetivo**
Adicionar acima do botão “+ Adicionar gastos” um indicador com duas seções (“Você está devendo” e “Está devendo você”), com ícones Phosphor `HandArrowUp`/`HandArrowDown` e cards por pessoa, calculando os saldos a partir dos splits do grupo, e com avatar via `imageUrl` persistido no banco (Clerk).

﻿Figma: https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3153-259&m=dev

---

**Decisões já fechadas**

- Layout exatamente igual ao Figma (rótulos + cards por pessoa).
- Ícones do Phosphor (`HandArrowUp`/`HandArrowDown`).
- Avatar via Clerk persistido no banco (novo campo `User.imageUrl`).
- Estado de loading: skeleton.
- Se grupo tiver mais de 2 membros: listar todos.
- Cálculo: net por pessoa usando o total da transação (não o split).

---

**Arquivos que serão alterados/criados**

1. **DB + serializers**

- `prisma/schema.prisma`
  - Adicionar campo `imageUrl String?` em `model User`.
- `src/lib/serializers/user.ts`
  - Incluir `imageUrl` no `UserSchema` e no `transform`.
- (Migração Prisma) gerar migração para `imageUrl`.

2. **Persistir imageUrl no setup**

- `src/app/api/users/setup/route.ts`
  - Usar `currentUser()` para ler `user.imageUrl` e salvar em `User.imageUrl` no `upsert`.
- `src/app/api/users/route.ts`
  - Garantir que `serializeUser` já inclua `imageUrl` (sem mudança de request body).

3. **Expor imageUrl nos grupos**

- `src/app/api/groups/route.ts`
- `src/app/api/groups/[groupId]/route.ts`
- `src/app/api/groups/[groupId]/members/route.ts`
  - Expandir `select` de `user` para incluir `imageUrl`.

4. **Expor payer (userId) nos splits**

- `src/app/api/transaction-splits/route.ts`
  - Adicionar `userId` em `unifiedTransaction.select` (payer).

5. **Tipos**

- `src/lib/expense-splitting/types.ts`
  - `GroupMemberUser`: adicionar `imageUrl?: string | null`.
  - `TransactionSplitParticipant.user`: adicionar `imageUrl?: string | null`.
  - `TransactionSplit.unifiedTransaction`: adicionar `userId: string`.

6. **Nova lógica de cálculo (com teste)**

- Novo arquivo: `src/lib/expense-splitting/split-balances.ts`
  - **Exportar tipos e funções:**

    ```ts
    export type SplitBalanceEntry = {
      userId: string;
      name: string;
      email: string | null;
      imageUrl: string | null;
      amountCents: number;
    };

    export type SplitBalances = {
      youOweTotalCents: number;
      owedToYouTotalCents: number;
      youOwe: SplitBalanceEntry[];
      owedToYou: SplitBalanceEntry[];
    };

    export function buildSplitBalances(args: {
      splits: TransactionSplit[];
      currentUserId: string | null | undefined;
      membersById: Record<string, GroupMemberUser | undefined>;
    }): SplitBalances;
    ```

  - **Regras:**
    - Para cada split:
      - `payerId = split.unifiedTransaction.userId`.
      - `totalCents = (brazilianAmount ?? amount)` convertido para centavos (valor absoluto).
      - Se `payerId === currentUserId`: para cada participante (exceto currentUser), soma **o total da transação** em `owedToYou`.
      - Se `payerId !== currentUserId`: se o currentUser participa, soma **o total da transação** em `youOwe` para o payer.
    - Ignorar splits sem `currentUserId` ou sem participação do usuário.
    - Agregar por `userId` e ordenar desc por `amountCents`.

7. **UI do indicador**

- `src/app/dividir-gastos/[groupId]/gastos/page.tsx`
  - Importar `HandArrowUp`, `HandArrowDown` de `@phosphor-icons/react`.
  - Importar `Avatar`, `AvatarImage`, `AvatarFallback`.
  - Importar `useCurrentUser`.
  - Importar `buildSplitBalances`.
  - **Novo bloco de UI** acima dos botões “+ Adicionar gastos” (tanto na área de loading quanto no estado normal):
    - Quando carregando (`isLoadingGroup || isLoadingGroupSplits || isLoadingCurrentUser`): mostrar skeleton do indicador.
    - Quando não há dados (arrays vazias): esconder indicador.
    - Quando há dados: renderizar duas seções, cada uma com:
      - linha de rótulo centralizada com ícone + texto.
      - lista de cards (um por pessoa).
  - **Helpers locais:**
    - `getDisplayName(user)` → nome || email || "Membro".
    - `getInitials(nameOrEmail)` → duas letras.
  - **Estrutura sugerida (Tailwind)**
    - Wrapper: `className="space-y-6 pb-6"`
    - Label: `className="flex items-center justify-center gap-2 text-sm text-muted-foreground"`
    - Card: `className="flex h-14 items-center justify-between rounded-xl border bg-white px-3 py-2"`
    - Avatar: `className="h-9 w-9"`
    - Nome: `text-sm font-medium`
    - Valor: `text-sm font-semibold`
  - **Mapeamento das entradas:**
    - `youOwe` → seção “Você está devendo”.
    - `owedToYou` → seção “Está devendo você”.
    - Valor: `formatCurrency(amountCents / 100)`.

---

**Testes**

1. **Unitário de cálculo**

- Novo arquivo: `src/lib/__tests__/split-balances.test.ts`
  - Casos:
    - Usuário é payer → soma para `owedToYou`.
    - Usuário não é payer → soma para `youOwe`.
    - Múltiplos splits com mesmo usuário → agrega corretamente.
    - Split sem participação do usuário → ignora.
    - Netear para o mesmo usuário (não duplica em listas).

2. **Página**

- `src/app/dividir-gastos/[groupId]/gastos/page.test.tsx`
  - Mock `useCurrentUser` retornando `{ user: { id: "user-1" } }`.
  - Mock `useTransactionSplits` com:
    - Split A: `payer=user-1`, participante `user-2` share=7980.
    - Split B: `payer=user-2`, participante `user-1` share=2500.
  - Assert:
    - “Você está devendo” presente + valor de `R$ 25,00`.
    - “Está devendo você” presente + valor de `R$ 79,80`.

---

**Assumptions**

- `HandArrowUp`/`HandArrowDown` existem em `@phosphor-icons/react` (já usado no projeto).
- Ordenação por `amountCents` desc para cards.
- Indicador é oculto quando não há dados (arrays vazias); skeleton apenas no loading.
- `User.imageUrl` preenchido via setup e usado para todos os membros.

---

**Validação (após implementação)**

1. Rodar testes:
   - `npm run test` (ou pelo menos os testes afetados).
2. Validar UI com `$browser`:
   - Acessar `/dividir-gastos/[groupId]/gastos`.
   - Verificar indicador acima do botão, layout e responsivo mobile.

**Status**

- Implementado e testado.
- Validação UI feita via agent-browser + CDP (desktop e mobile).

---

**Se aprovado, próximo passo**
Implementar as mudanças acima na ordem: schema → API → types → helper → UI → testes → validação.
