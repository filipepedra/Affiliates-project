# Implementar couples-frontend-v1 (divisão de gastos para casais)

Este plano é um documento vivo. As seções "Progress", "Surprises & Discoveries", "Decision Log" e "Outcomes & Retrospective" devem ser mantidas atualizadas conforme o trabalho avança. O arquivo de referência das regras é .agents/PLANS.md e este plano precisa permanecer em conformidade com ele.

## Purpose / Big Picture

Depois deste trabalho, o usuário conseguirá iniciar a funcionalidade de divisão de gastos para casais a partir da home, ver seus grupos, abrir um grupo específico e marcar transações dos últimos 30 dias para dividir 50/50 com o parceiro. O usuário verá listas fiéis ao Figma, poderá adicionar gastos em um drawer (painel deslizante) com seleção múltipla, e conseguirá desfazer divisões feitas. O resultado será verificável navegando em http://localhost:3000/, abrindo o menu do avatar para acessar “Dividir gastos”, listando grupos em /grupos e vendo os splits em /grupos/[groupId]/gastos com o drawer funcionando e os eventos analytics emitidos.

## Progress

- [x] (2025-12-21 18:00Z) Plano inicial criado e salvo em .agents/plans/couples-frontend-v1.md.
- [ ] (2025-12-21 18:00Z) Ajustar backend de /api/unified-transactions para suportar filtros de 30 dias e elegibilidade.
- [ ] (2025-12-21 18:00Z) Criar wrappers de API e hooks React Query para grupos, splits e transações elegíveis.
- [ ] (2025-12-21 18:00Z) Implementar telas /grupos e /grupos/[groupId]/gastos conforme Figma.
- [ ] (2025-12-21 18:00Z) Adicionar item “Dividir gastos” no menu do avatar na home.
- [ ] (2025-12-21 18:00Z) Integrar analytics (Segment + PostHog) com eventos centralizados.
- [ ] (2025-12-21 18:00Z) Validar manualmente o fluxo ponta a ponta e rodar testes recomendados.

## Surprises & Discoveries

Nenhuma descoberta registrada ainda.

## Decision Log

- Decision: Usar janela móvel de 30 dias (rolling) para o filtro de transações elegíveis.
  Rationale: Segue o pedido do MVP e evita depender de monthStartDay.
  Date/Author: 2025-12-21 / Codex.

- Decision: Exigir type=DEBITO quando eligibleOnly=1; retornar 400 caso contrário.
  Rationale: Mantém contrato explícito do endpoint e evita comportamento implícito confuso.
  Date/Author: 2025-12-21 / Codex.

- Decision: MVP assume grupos com exatamente 2 membros ativos (casal); não tratar grupos maiores.
  Rationale: Simplifica o fluxo 50/50 e elimina UI extra.
  Date/Author: 2025-12-21 / Codex.

- Decision: Divisão múltipla para na primeira falha e mostra erro via toast mantendo a seleção.
  Rationale: Evita estados parciais inesperados e mantém o usuário no controle.
  Date/Author: 2025-12-21 / Codex.

- Decision: Drawer de sucesso permanece aberto no estado de sucesso; usuário fecha clicando fora.
  Rationale: Alinha ao comportamento do Figma e evita CTAs adicionais.
  Date/Author: 2025-12-21 / Codex.

- Decision: Mapear ícones de grupos via Lucide com fallback para Users.
  Rationale: Permite consistência visual com o Figma sem depender de emojis arbitrários.
  Date/Author: 2025-12-21 / Codex.

## Outcomes & Retrospective

Sem resultados ainda. Esta seção será preenchida ao final de marcos relevantes ou da entrega completa.

## Context and Orientation

Este repositório é um app Next.js (App Router) com React 18, TypeScript e Prisma. O fluxo de dados padrão é Client Component → hook React Query em src/hooks → wrapper em src/lib/api.ts → route handler em src/app/api → serializer em src/lib/serializers. A funcionalidade de divisão de despesas já existe no backend e está documentada em docs/expense-splitting.md. Os endpoints relevantes são /api/groups, /api/groups/{groupId} e /api/transaction-splits.

“Unified transactions” são transações unificadas que vivem no banco e são servidas por src/app/api/unified-transactions/route.ts e pela lógica de src/lib/unified-transactions.ts. “Drawer” é o componente de painel deslizante do shadcn/ui (src/components/ui/drawer.tsx). Os componentes shadcn existentes ficam em src/components/ui e devem ser usados sem alterar os componentes base compartilhados. O menu de avatar da home fica em src/components/user-nav.tsx.

As telas a implementar são:
- /grupos (lista de grupos do usuário com empty state conforme Figma).
- /grupos/[groupId]/gastos (lista de splits do grupo e drawer de seleção de transações elegíveis com estado de sucesso).

Os layouts devem ser o mais fiéis possível ao Figma. As referências de design são os nós fornecidos pelo usuário (home menu, lista de grupos, lista de gastos, drawer e estado de sucesso). Use o shadcn MCP se precisar de exemplos de composição dos componentes.

## Figma

Esta seção descreve as telas com as referências diretas do Figma para que o layout seja reproduzido com fidelidade usando componentes shadcn. Cada URL aponta para o nó exato do protótipo.

- Tela 1 (Home, menu do avatar): adicionar o item “Dividir gastos” no menu. Referência: https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3045-128&m=dev

- Tela 2 (/grupos): lista de grupos do usuário.
Empty state: https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=2749-12466&m=dev
Exemplo com grupo “casal” listado: https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3045-521&m=dev

- Tela 3 (/grupos/[groupId]/gastos): lista de gastos divididos do grupo.
Empty state: https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3045-95&m=dev
Exemplo com gastos: https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3045-6&m=dev e https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3045-133&m=dev

Drawer de seleção de gastos (Adicionar gastos):
https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3045-230&m=dev
https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3045-325&m=dev
https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3045-422&m=dev

Drawer de sucesso (após dividir): https://www.figma.com/design/fT9MXTJqsXI8UOgAQQb5KB/Prot%C3%B3tipo?node-id=3055-770&m=dev

## Diagram

O diagrama abaixo resume o fluxo da feature. Ele deve ser usado apenas como guia visual do plano.

```
    flowchart LR
        A["Home: menu do avatar"] -->|"Dividir gastos"| B["/grupos"]
        B --> C["/grupos/{groupId}/gastos"]
        C --> D["Drawer: selecionar transações"]
        D -->|GET| E["/api/unified-transactions<br/>view=transactions&type=DEBITO&days=30&eligibleOnly=1"]
        C -->|GET| F["/api/transaction-splits?groupId=..."]
        D -->|POST| G["/api/transaction-splits<br/>split: 50-50"]
        C -->|DELETE| H["/api/transaction-splits/{splitId}<br/>(desfazer)"]
        B -->|GET| I["/api/groups"]
```

## Analytics

Esta seção define o que será instrumentado em analytics e onde a lógica ficará. Todos os eventos devem evitar PII e não podem incluir nomes, emails, ids sensíveis ou dados detalhados de transações. Use apenas contagens e flags de estado. Os nomes dos eventos e das propriedades devem ficar centralizados em um arquivo de constantes (por exemplo, src/lib/analytics/expense-splitting-events.ts) para evitar strings ad-hoc.

### Posthog

O PostHog já está configurado via provider e deve permanecer desabilitado em desenvolvimento/localhost. A instrumentação planejada é client-side, usando o hook do PostHog (posthog-js/react) dentro das páginas e componentes específicos do fluxo de divisão. Eventos sugeridos:

- PostHog Event: expense_splitting_drawer_opened
  Properties: { group_member_count: number, has_existing_splits: boolean }

- PostHog Event: expense_splitting_create_started
  Properties: { selected_count: number }

- PostHog Event: expense_splitting_create_success
  Properties: { selected_count: number }

- PostHog Event: expense_splitting_create_failed
  Properties: { selected_count: number, error_kind: "validation" | "conflict" | "unknown" }

- PostHog Event: expense_splitting_void_confirmed
  Properties: { had_confirmation: true }

### Sentry

O Sentry já está configurado para Next.js no repositório (sentry.*.config.ts). Não criar novos boundaries globais. Para este fluxo, apenas capturar erros inesperados durante ações críticas (carregar transações elegíveis, criar split, desfazer split) usando captureException com contexto mínimo. O contexto deve incluir somente a ação (por exemplo, "create_split"), o status HTTP quando existir, e a quantidade de itens selecionados. Não anexar ids de transação, nomes, emails, ou payloads completos. Erros previstos (como validação 400) devem continuar sendo apresentados ao usuário via toast sem captura adicional, exceto se ocorrerem de forma inesperada (status 500 ou erro não classificado).

## Plan of Work

Primeiro, ajustar o backend de /api/unified-transactions para aceitar dois novos parâmetros de query no modo view=transactions: days (inteiro positivo) e eligibleOnly (booleano). O parâmetro days aplicará um filtro de data (transactionDate >= hoje - days) e eligibleOnly aplicará filtros de elegibilidade (DEBITO, não parcelado, não pagamento de fatura, não investimento). Se eligibleOnly estiver presente sem type=DEBITO, retornar 400 com mensagem clara. Esse ajuste deve acontecer em src/lib/unified-transactions.ts (parse e fetch) e em src/app/api/unified-transactions/route.ts (passagem dos novos parâmetros). Atualizar ou adicionar testes unitários para garantir a validação de query.

Em seguida, criar wrappers em src/lib/api.ts e hooks em src/hooks para: listar grupos, carregar detalhes do grupo, listar splits por grupo, criar split e deletar split, além de buscar transações elegíveis para o drawer. Esses hooks devem usar React Query e seguir o padrão dos hooks existentes, incluindo invalidação de cache após mutações.

Depois, implementar a UI em duas páginas novas: src/app/grupos/page.tsx e src/app/grupos/[groupId]/gastos/page.tsx. Ambas serão Client Components porque usarão hooks. A página /grupos deve renderizar o empty state do Figma quando não houver grupos. A página /grupos/[groupId]/gastos deve mostrar o cabeçalho com informações do grupo, lista de splits do grupo e botão “Adicionar gastos” que abre o drawer. O drawer deve listar transações elegíveis dos últimos 30 dias, com seleção múltipla via checkbox, sem “Selecionar tudo”. O botão “Dividir selecionados” ficará desabilitado quando não houver seleção. Quando o usuário confirmar, o app deve criar splits em sequência e parar na primeira falha, mostrando toast de erro e mantendo seleção. Quando todas as divisões forem bem sucedidas, trocar o conteúdo do drawer para o estado de sucesso do Figma; o usuário poderá fechar clicando fora. Ao desfazer um split, abrir um AlertDialog de confirmação e chamar DELETE /api/transaction-splits/{splitId} com invalidação de cache.

Por fim, adicionar o item “Dividir gastos” no menu de avatar em src/components/user-nav.tsx apontando para /grupos. Integrar analytics (Segment e PostHog) com eventos centralizados em um arquivo de constantes, garantindo que não haja PII sensível. Validar o fluxo manualmente e rodar os comandos de lint, typecheck e testes pertinentes.

## Concrete Steps

Trabalhar no diretório /Users/thomasmachado/Github/worktrees/couples-v1.

1) Atualizar o backend do endpoint /api/unified-transactions para suportar days e eligibleOnly.
   - Editar src/lib/unified-transactions.ts para:
     - Expandir UnifiedTransactionsQueryParams e parseUnifiedTransactionsQuery para aceitar days (inteiro positivo) e eligibleOnly (booleano).
     - Aplicar filtro por data e elegibilidade apenas quando view=transactions.
     - Retornar erro 400 quando eligibleOnly=1 sem type=DEBITO.
   - Editar src/app/api/unified-transactions/route.ts para repassar os novos parâmetros.
   - Adicionar testes unitários em src/lib/__tests__/unified-transactions-query.test.ts (ou em arquivo existente apropriado) cobrindo:
     - eligibleOnly sem type gera erro.
     - days inválido gera erro.
     - view=transactions com days/eligibleOnly válido produz filtro.

2) Adicionar wrappers de API e hooks.
   - Em src/lib/api.ts, criar funções: getGroups, getGroup, getTransactionSplits, createTransactionSplit, deleteTransactionSplit, getEligibleUnifiedTransactions.
   - Em src/hooks, criar:
     - useGroups
     - useGroup
     - useTransactionSplits
     - useCreateTransactionSplit
     - useDeleteTransactionSplit
     - useEligibleUnifiedTransactions
   - Garantir invalidação de cache via React Query após create/delete.

3) Mapear ícones de grupos.
   - Criar src/lib/expense-splitting/group-icons.ts com um mapa de string → ícone Lucide e fallback Users.
   - Proposta de mapa curto: home, heart, users, baby, pet, travel, food, shopping, car, plane.

4) Implementar /grupos.
   - Criar src/app/grupos/page.tsx.
   - Renderizar lista de grupos e empty state conforme Figma.
   - Cada grupo deve linkar para /grupos/[groupId]/gastos.

5) Implementar /grupos/[groupId]/gastos.
   - Criar src/app/grupos/[groupId]/gastos/page.tsx.
   - Buscar dados do grupo para exibir nome e membros.
   - Buscar splits e renderizar cards/linhas conforme Figma, incluindo ação “Desfazer” com AlertDialog.
   - Implementar o Drawer de “Adicionar gastos” com lista de transações elegíveis (últimos 30 dias), seleção múltipla e botão “Dividir selecionados”.
   - No sucesso, mostrar estado de sucesso do drawer conforme Figma, sem CTA; fechamento por clique fora.

6) Integrar menu da home.
   - Editar src/components/user-nav.tsx para adicionar item “Dividir gastos”.

7) Analytics.
   - Criar arquivo de constantes (ex.: src/lib/analytics/expense-splitting-events.ts) com nomes de eventos e propriedades.
   - Eventos mínimos sugeridos: abrir drawer, confirmar divisão (sucesso/falha), desfazer split.
   - Usar trackEvent para Segment e usePostHog para PostHog; evitar PII.

8) Verificação manual e testes.
   - Rodar typecheck e lint.
   - Subir o app e validar fluxo na UI.

## Validation and Acceptance

Iniciar o servidor e validar comportamento end-to-end.

- Rodar:

    npm run dev

- Acesse http://localhost:3000/ e abra o menu do avatar. Esperado: item “Dividir gastos” aparece e navega para /grupos.
- Em /grupos:
  - Se não houver grupos: aparece empty state do Figma.
  - Se houver grupos: lista com ícone, nome e CTA para abrir o grupo.
- Em /grupos/[groupId]/gastos:
  - Lista de splits é exibida, com ação “Desfazer” pedindo confirmação e removendo o split após confirmar.
  - Botão “Adicionar gastos” abre drawer com transações elegíveis dos últimos 30 dias.
  - Selecionar múltiplas transações e clicar “Dividir selecionados” cria splits 50/50; em sucesso, drawer mostra estado de sucesso conforme Figma.
  - Se ocorrer a primeira falha, o processo para, exibe toast de erro e mantém a seleção.

Testes e qualidade:

- Rodar:

    npx tsc --noEmit

  Esperado: sem erros de TypeScript.

- Rodar:

    npm run lint

  Esperado: sem erros de lint.

- Rodar testes unitários relacionados (se adicionados):

    npm run test

  Esperado: todos os testes passam; o novo teste de query deve falhar antes da mudança e passar depois.

## Idempotence and Recovery

As alterações são aditivas e seguras para reaplicação. Se algum passo falhar, reabra o arquivo específico e reaplique a edição. Para reverter localmente, remova os novos arquivos criados e reverta as alterações nos arquivos existentes com `git checkout -- <arquivo>` apenas se solicitado pelo usuário. Evite qualquer comando destrutivo automático.

## Artifacts and Notes

Exemplo de chamada esperada (apenas para validação manual):

  GET /api/unified-transactions?view=transactions&type=DEBITO&days=30&eligibleOnly=1

Exemplo de resposta esperada (estrutura):

  { success: true, data: { transactions: [ ... ], totalTransactions: N }, view: "transactions" }

## Interfaces and Dependencies

Backend:
- Em src/lib/unified-transactions.ts, manter e estender:
  - parseUnifiedTransactionsQuery(searchParams): deve aceitar days (number) e eligibleOnly (boolean).
  - fetchUnifiedTransactions({ userId, creditDebitType, category, view, limit, days, eligibleOnly }): deve aplicar filtros quando view=transactions.
- Em src/app/api/unified-transactions/route.ts, repassar days e eligibleOnly para fetchUnifiedTransactions e retornar erro 400 quando a validação falhar.

Frontend:
- Em src/lib/api.ts, expor funções:
  - getGroups(): Promise<Group[]>
  - getGroup(groupId: string): Promise<Group>
  - getTransactionSplits(groupId: string): Promise<TransactionSplit[]>
  - createTransactionSplit(payload: { unifiedTransactionId: string; groupId: string; participants: { userId: string; shareBps: number }[] }): Promise<TransactionSplit>
  - deleteTransactionSplit(splitId: string): Promise<void>
  - getEligibleUnifiedTransactions(days = 30): Promise<SerializedTransaction[]>

- Em src/hooks, expor hooks que encapsulam React Query e invalidação de cache.

UI:
- Usar componentes shadcn existentes em src/components/ui: Button, Card, Drawer, Checkbox, Separator, AlertDialog, Skeleton, Badge.
- Não alterar componentes base em src/components; criar componentes específicos em novas pastas se necessário.

Analytics:
- Centralizar nomes de eventos e propriedades em um arquivo dedicado e reutilizar na UI.
- Evitar enviar emails, ids sensíveis, ou dados detalhados de transações. Use contagens e flags.

Plan Change Note: Adicionadas as seções "Figma", "Diagram" e "Analytics" com detalhes solicitados pelo usuário para ampliar a fidelidade visual, documentar o fluxo e explicitar instrumentação de PostHog/Sentry. 2025-12-21 / Codex.
