**Plano Completo: Tela 2 de divisão personalizada de gastos (com PostHog)**

**1) Objetivo e sucesso**
- **Objetivo**: permitir ao usuário definir um percentual personalizado por membro na criação de splits, mantendo o default do grupo como ponto de partida.
- **Sucesso**:
  - Tela 2 aparece entre seleção de transações e sucesso.
  - Percentuais começam com o default do grupo.
  - Checkbox zera o membro (0%) e desabilita o input.
  - Soma precisa ser **exatamente 100%** para confirmar.
  - Splits criados com percentuais personalizados.
  - Evento PostHog único disparado quando o split **difere** do padrão.

**2) Referências de design**
- Figma: `fT9MXTJqsXI8UOgAQQb5KB`
- Tela 2 (todos selecionados): node `2811:21949`
- Tela 2 (um deselecionado): node `2846:1498`

**3) Decisões confirmadas**
- Tela 2 dentro do mesmo Drawer (passo intermediário).
- Soma exata 100% para habilitar “Confirmar”.
- Precisão até 2 casas decimais (bps).
- Evento único PostHog quando houve alteração do padrão.

**4) Arquivos a alterar**
- `src/app/dividir-gastos/[groupId]/gastos/page.tsx`
- `src/lib/validations/transaction-splits.ts`
- `src/lib/__tests__/transaction-splits.test.ts`
- `src/app/dividir-gastos/[groupId]/gastos/page.test.tsx`
- `src/lib/analytics/expense-splitting-events.ts`

---

## 5) PostHog (novo evento único)
- **Evento**: `expense_splitting_custom_split_set`
- **Quando**: clique em “Confirmar” na Tela 2 **apenas** se o split final for diferente do default.
- **Propriedades**:
  - `selected_count`
  - `member_count`
  - `total_share_bps` (sempre 10000)
  - `has_zero_share` (boolean)
  - `changed_member_count` (qtd de membros cujo share difere do default)
- **Implementação**:
  - Em `src/lib/analytics/expense-splitting-events.ts`:
    - Adicionar:
      - `customSplitSet: "expense_splitting_custom_split_set"`
    - Adicionar propriedades:
      - `changedMemberCount: "changed_member_count"`
      - `totalShareBps: "total_share_bps"`
      - `hasZeroShare: "has_zero_share"`
  - Em `handleConfirmSplit()`:
    - Comparar `shareBpsByUserId` com `defaultShareBpsByUserId`.
    - Se houve diferença: `trackEvent(...)` + `posthog?.capture(...)`.

---

## 6) Mudança de validação (backend compartilhado)
- **Arquivo**: `src/lib/validations/transaction-splits.ts`
- **Mudança**:
  - `transactionSplitParticipantSchema` deve aceitar `shareBps = 0`.
  - Atual: `.min(1)` ? **novo** `.min(0)`
- **Testes**:
  - `src/lib/__tests__/transaction-splits.test.ts`:
    - Novo teste: valida schema com `shareBps: 0` + soma 10000.

---

## 7) Fluxo de UI (Tela 1 ? Tela 2 ? Tela 3)

### Tela 1 (lista existente)
- Botão final muda para **“Definir divisão”** (ou “Continuar”).
- Ao clicar:
  - valida `groupId`, `selectedIds.size > 0`, `activeMembers.length >= 2`.
  - inicializa percentuais e avança para Tela 2.

### Tela 2 (nova etapa do Drawer)
- Layout conforme Figma:
  - título “Defina como dividir”
  - lista de membros com avatar, nome, input de percentual à direita, e checkbox circular.
  - botão “Confirmar” no rodapé.
- Regras:
  - Soma precisa ser exatamente 100%.
  - Checkbox desmarcado força 0% e desabilita input.
  - Mostrar erro se soma ? 100%.
- Dados:
  - percentuais iniciam com o **default** do grupo (`defaultWeight`).

### Tela 3 (sucesso existente)
- Mantém estado atual.

---

## 8) Implementacao detalhada (page.tsx)

### Imports novos
- `Avatar`, `AvatarFallback` de `@/components/ui/avatar`
- `Input` de `@/components/ui/input`
- `calculateShareBpsFromWeights`, `TOTAL_BASIS_POINTS` de `@/lib/transaction-splits`

### Estado
```ts
const [drawerStep, setDrawerStep] = useState<"list" | "split" | "success">("list");
const [shareBpsByUserId, setShareBpsByUserId] = useState<Record<string, number>>({});
const [lastActiveShareBpsByUserId, setLastActiveShareBpsByUserId] = useState<Record<string, number>>({});
```

### Calculo de defaults
```ts
const defaultShareBpsByUserId = useMemo(() => {
  const weights = activeMembers.map(m => m.defaultWeight ?? 1);
  const shares = calculateShareBpsFromWeights(weights);
  return Object.fromEntries(activeMembers.map((m, i) => [m.userId, shares[i]]));
}, [activeMembers]);
```

### Helpers
- `totalShareBps = sum(shareBpsByUserId)`
- `isShareValid = totalShareBps === TOTAL_BASIS_POINTS`
- `formatPercent(bps)`
- `parsePercentToBps(raw)` com virgula e ponto

### Handlers
- `handleProceedToSplit()`
  - validacoes
  - seta `shareBpsByUserId` e `lastActiveShareBpsByUserId` com default
  - `setDrawerStep("split")`
- `handleToggleMember(userId)`
  - se ativo -> salva ultimo e zera
  - se 0 -> restaura ultimo ou default
- `handleShareChange(userId, rawValue)`
  - parseia -> bps
  - impede total > 10000 (clamp)
  - atualiza `shareBpsByUserId`
- `handleConfirmSplit()`
  - valida soma 100%
  - dispara evento PostHog se houve alteracao vs default
  - cria splits usando `participants` com `shareBps` customizados
  - vai para sucesso

---

## 9) Mudancas no conteudo textual
- Substituir “Para dividir 50/50...” por:
  - “Para dividir gastos, o grupo precisa ter pelo menos 2 membros ativos.”
- Botoes:
  - Tela 1: “Definir divisao”
  - Tela 2: “Confirmar”

---

## 10) Testes

### `src/lib/__tests__/transaction-splits.test.ts`
- Caso: valida schema com `shareBps: 0` + soma 10000.

### `src/app/dividir-gastos/[groupId]/gastos/page.test.tsx`
- Atualizar fluxo:
  1. clicar “+ Adicionar gastos”
  2. selecionar transacao
  3. clicar “Definir divisao”
  4. ver “Defina como dividir”
  5. clicar “Confirmar”
  6. `createSplitMock` chamado com `shareBps` default (ex.: 5000/5000)

---

## 11) Aceite
- Tela 2 conforme design.
- Soma obrigatoria 100%.
- Checkbox força 0%.
- Split criado com percentuais customizados.
- Evento PostHog disparado somente quando ha alteracao vs default.

---

## 12) Validacao manual ($browser)
- Fluxo completo em mobile:
  - selecao -> Tela 2 -> confirmacao -> sucesso
- Testar soma invalida (botao desabilitado + mensagem)
- Testar checkbox 0% e restauracao
- Confirmar PostHog apenas quando alteracao != default
