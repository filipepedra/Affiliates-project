# Frontend Components

## EmptyState

**Name**: `EmptyState`

**Import**: `@/components/empty-state`

**Parameters**

- `icon` (ReactNode): Icon or emoji shown inside the circle. Use `@phosphor-icons/react` by default for this slot.
- `titleText` (string): Title text for the empty state.
- `bodyText` (string): Supporting description text.
- `ctaText` (string, optional): Call-to-action label.
- `ctaFunction` (() => void, optional): Handler for the CTA button.
- `ctaButtonProps` (Button props except `onClick`, optional): Extra props forwarded to the CTA button.

**Usage**

```tsx
import { EmptyState } from "@/components/empty-state";
import { Receipt } from "@phosphor-icons/react";

<EmptyState
  icon={<Receipt className="h-6 w-6 text-muted-foreground" />}
  titleText="Nenhum gasto dividido"
  bodyText="Adicione gastos do casal para começar a acompanhar as divisões feitas nos últimos 30 dias."
  ctaText="Adicionar gastos"
  ctaFunction={() => setDrawerOpen(true)}
/>;
```

## CircularIconButton

**Name**: `CircularIconButton`

**Import**: `@/components/circular-icon-button`

**Parameters**

- `aria-label` (string): Accessible label for the icon-only button.
- `icon` (`Icon`): Phosphor icon component rendered inside the circular button.
- `iconClassName` (string, optional): Extra class names merged with the default black icon color.
- `iconSize` (`IconProps["size"]`, optional): Icon size; defaults to `24`.
- `iconWeight` (`IconProps["weight"]`, optional): Phosphor icon weight.
- Other button props (optional): Forwarded to the root `<button>` element.

**Behavior**

- Shared 32px circular icon button for compact icon-only actions.
- Defaults `type="button"` to avoid accidental form submits; pass another `type` explicitly when needed.
- Forwards refs to the underlying `<button>` for focus management and anchored primitives.
- Applies the stronger shared `border-border-strong`, white background, `shadow-teller-minimal`, and `hover:shadow-teller-hover-strong` treatment for compact circular actions.

**Usage**

```tsx
import { CircularIconButton } from "@/components/circular-icon-button";
import { ArrowLeft } from "@phosphor-icons/react";

<CircularIconButton
  aria-label="Voltar"
  icon={ArrowLeft}
  iconClassName="transition group-hover:text-primary"
  onClick={handleBack}
/>;
```

## TitleHeader

**Name**: `TitleHeader`

**Import**: `@/components/title-header`

**Parameters**

- `titleText` (string): Title text for the header.
- `backButtonFunction` (() => void, optional): Handler for the back button; when omitted, the button is hidden.
- `menuButtonFunction` (() => void, optional): Handler for the 3-dots action button on the right; when omitted, the menu button is hidden.
- `menuButtonAriaLabel` (string, optional): Accessible label for the 3-dots button (default: `"Abrir menu"`).
- `rightIconButton` (`{ ariaLabel: string; icon: Icon; iconClassName?: string; iconSize?: IconProps["size"]; iconWeight?: IconProps["weight"]; onClick: () => void }`, optional): Custom circular Phosphor icon action on the right.
- `rightAction` (`ReactNode`, optional): Custom right-side action node.

**Behavior**

- The title is absolutely centered in the full header width, so left/right actions do not shift the title when only one side has an action.

**Usage**

```tsx
import { TitleHeader } from "@/components/title-header";

<TitleHeader
  titleText="Casal"
  backButtonFunction={() => router.push("/split-group")}
  menuButtonFunction={() => setDrawerOpen(true)}
  menuButtonAriaLabel="Abrir ações do grupo"
/>;
```

## useSafeBack

**Import**: `@/hooks/use-safe-back`

**Signature**: `useSafeBack(fallback?: string): () => void`

**Behavior**

- Returns a callback that calls `router.back()` when `window.history.length > 1`, otherwise routes to `fallback` (default: `"/"`).
- `window.history.length` is shared with the surrounding tab session, so it can be `> 1` on a cold deep-link into the app. The heuristic is best-effort.
- For onboarding/entry-point routes where there is no meaningful destination to go back to (for example `/welcome`), omit `backButtonFunction` on `TitleHeader` instead of relying on the fallback.

**Mobile `TitleHeader` convention**

For non-home authenticated pages added after the mobile chrome change (see `useIsMobileApp`), the canonical pattern is to render `<TitleHeader>` only on mobile, since the desktop top header is already shown:

```tsx
const isMobileApp = useIsMobileApp();
const safeBack = useSafeBack();

return (
  <Layout>
    {isMobileApp && (
      <TitleHeader titleText="Categorias" backButtonFunction={safeBack} />
    )}
    {/* page body */}
  </Layout>
);
```

## BoxButton

**Name**: `BoxButton`

**Import**: `@/components/box-button`

**Parameters**

- `href` (string, optional): When provided, renders the component as a semantic link instead of a button.
- `icon` (ReactNode): Icon element shown on the left. Use `@phosphor-icons/react` by default for this slot.
- `titleText` (string): Primary label text.
- `secondaryText` (string, optional): Supporting text below the title.
- Other button props (optional): Forwarded to the root button element when `href` is not used.

**Behavior**

- Renders a semantic `<button type="button">` by default, so click and keyboard activation live in the component itself.
- For navigation, pass `href` so the root semantics stay link-based instead of nesting interactive elements.
- Uses the shared `shadow-soft` token (`0 1px 4px rgba(0, 0, 0, 0.05)`) as its resting elevation.

**Usage**

```tsx
import { BoxButton } from "@/components/box-button";
import { House } from "@phosphor-icons/react";

<BoxButton
  icon={<House className="h-6 w-6 text-muted-foreground" />}
  titleText="Casal"
  secondaryText="2 membros"
/>;

<BoxButton
  href="/split-group/123"
  icon={<House className="h-6 w-6 text-muted-foreground" />}
  titleText="Abrir grupo"
/>;
```

## Layout

**Name**: `Layout`

**Import**: `@/components/layout`

**Parameters**

- `children` (ReactNode): Page content rendered inside the main layout container.
- `showTellerButton` (boolean, optional): Controls whether the floating `TellerButton` is rendered (defaults to `true`).

**Usage**

```tsx
import { Layout } from "@/components/layout";

<Layout showTellerButton={false}>
  <p>Conteúdo principal da tela.</p>
</Layout>;
```

## Teller Agent Streaming Blocks

**Module**: `src/components/teller-agent-streaming-indicator.tsx`

**Behavior**

- The temporary `Pensando` block uses Framer Motion `AnimatePresence` around `Shimmer` for friendly progress while a message is in flight. Idle progress appears after 700 ms, clears on ready/error terminal states, and terminal tool labels stay visible for a 1000 ms lock while generation is active.
- `TellerAgentStreamingIndicator` is also reused during first-message chat bootstrap with the literal label `Iniciando`, so empty new threads show immediate progress before the initial assistant greeting arrives.
- Tool-specific temporary labels are defined for `tool-get_user_data`, `tool-web_search`, and Firecrawl tool parts (`tool-firecrawl_search`, `tool-firecrawl_scrape`, `tool-firecrawl_extract`), each with `start`, `success`, and `error` copy.
- Real streamed `tool-*` parts continue to use AI Elements `Tool` in `src/components/agent-chat-page.tsx`.
- Provider-emitted non-empty `reasoning` parts use AI Elements `Reasoning` if present in messages, but the chat API does not opt in to forwarding raw provider reasoning to the browser by default.

## TellerAgentChartCard

**Name**: `TellerAgentChartCard`

**Import**: `@/components/teller-agent-chart-card`

**Parameters**

- `payload` (`TellerAgentChartPayload`): Validated chart payload emitted by the Teller Agent `build_chart` tool.
- `className` (string, optional): Extra classes for the chart card wrapper.

**Behavior**

- Renders a compact chart card with the payload title for the strict `build_chart` union: cartesian (`line`, `bar`, `stackedBar`, `area`, `stackedArea`), composition (`donut`), and progress (`radial`).
- Cartesian charts render through the existing shadcn/Recharts wrapper. `area` and `stackedArea` use `AreaChart`/`Area`; `stackedBar` and `stackedArea` use `stackId="total"`.
- Supports `orientation: "horizontal"` for `bar` and `stackedBar` payloads by using Recharts `layout="vertical"`, swapping the category/value axes, and capping the computed chart height. `line`, `area`, and `stackedArea` never render horizontally because the schema rejects that orientation.
- Donut charts use `PieChart`/`Pie` with an inner radius, local slice visibility toggles, and a frontend-calculated center metric (`total`, `largestSlice`, or hidden with `none`).
- Radial charts use `RadialBarChart`/`RadialBar`, calculate `value / maxValue` in the frontend, cap only the visual arc at 100%, and show the real percentage plus formatted `value` versus `maxValue`.
- Starts from `defaultPeriodKey` whenever a persisted chart is rehydrated from chat history, and realigns selected-period / visibility state if a rehydration replaces the payload for an existing card.
- Keeps period selection, series visibility, and donut slice visibility local to the component; those controls do not send chat messages or call the API.
- Shows series visibility controls only when a cartesian payload has more than one series. Radial charts have no visibility toggles because the contract supports one primary metric only.
- Does not render payload description/explanation copy; explanatory text belongs in the surrounding assistant message.
- Invalid or legacy dynamic-row persisted outputs fail `parseTellerAgentChartPayload` and remain on the generic tool renderer.

**Usage**

```tsx
import { TellerAgentChartCard } from "@/components/teller-agent-chart-card";

<TellerAgentChartCard payload={chartPayload} />;
```

## SyncProgressBar

**Name**: `SyncProgressBar`

**Import**: `@/components/sync-progress-bar`

**Parameters**

- `status` (string | null): Status atual do sync job.
- `progressPct` (number): Percentual de progresso exibido no anel radial.
- `step` (string | null): Etapa atual do sync job.
- `error` (string | null): Erro retornado pelo sync job.
- `message` (string | null): Mensagem adicional do sync job.
- `categorizationPhase` (`"categorizing" | "analyzing" | null`): Fase projetada da categorização quando `step="categorization-enqueued"`.
- `isVisible` (boolean): Controla se a barra aparece no topo.

**Usage**

```tsx
import { SyncProgressBar } from "@/components/sync-progress-bar";

<SyncProgressBar
  status="RUNNING"
  progressPct={15}
  step="resources"
  error={null}
  message={null}
  categorizationPhase={null}
  isVisible
/>;
```

## WhatsAppNotificationSettings

**Name**: `WhatsAppNotificationSettings`

**Import**: `@/components/whatsapp-notification-settings`

**Parameters**

- None.

**Rendered cards**

- Resumo semanal card — toggleable weekly digest preference with a WhatsApp channel badge (`<Badge variant="secondary">`) inline with the title.
- Resumo mensal card — disabled coming-soon placeholder with WhatsApp badge and "Em breve" span.

**Canais de Notificação drawer**

Opened via the "Canais de Notificação" button or the blocked-save alert. Contains two sections:

- **Celular**: shows the effective phone source label (Clerk / user-configured / none), current display value, and an editable input pre-filled with `fallbackPhone.display`. Input is disabled by default (view mode); clicking "Editar" enables it and changes the footer button to "Salvar". After a successful save the drawer returns to view mode without closing.
- **Email**: read-only Clerk email with hint "Notificações por email em breve."

Opening from the blocked-save alert (`blockedSaveMessage`) sets the drawer directly to edit mode.

**Usage**

```tsx
import { WhatsAppNotificationSettings } from "@/components/whatsapp-notification-settings";

<WhatsAppNotificationSettings />;
```

## Toast (Custom)

**Module**: `@/hooks/use-toast`

**Renderer**: `@/components/ui/toaster` (mounted globally in `ClientProviders`)

**Supported variants**

- `default` — neutral info icon.
- `success` — emerald `CheckCircle` icon.
- `destructive` — red `XCircle` icon.
- `warning` — amber `Warning` icon for unavailable or cautionary states.

**Usage**

```tsx
import { toast } from "@/hooks/use-toast";

toast({
  variant: "destructive",
  description: "Não foi possível salvar",
});
```

**Guideline**

- Use only the custom toast system above.
- Do not import `sonner` in new code.
- Toasts render as top-positioned pills: titles stay single-line and truncated, while descriptions wrap normally, break long words, and are clamped to 3 lines to avoid mobile overflow.

## AdminUserCombobox

**Name**: `AdminUserCombobox`

**Import**: `@/components/admin/admin-user-combobox`

**Parameters**

- `users` (`SerializedAdminUser[]`): Lista visível de usuários renderizada no combobox.
- `selectedUser` (`SerializedAdminUser | undefined`): Usuário atualmente selecionado para compor o label do gatilho.
- `setSelectedUserId` (`(nextUserId?: string) => void`): Atualiza o `userId` selecionado, normalmente sincronizado com a URL.
- `searchValue` (`string`): Valor controlado do campo de busca.
- `setSearchValue` (`(value: string) => void`): Atualiza a busca digitada.
- `isSearchingUsers` (`boolean`): Exibe estado de carregamento enquanto a busca remota está em andamento.
- `searchError` (`Error | null`): Exibe erro inline quando a busca falha.

**Behavior**

- O componente usa busca controlada externamente; ele não faz fetch por conta própria.
- O `cmdk` interno roda com `shouldFilter={false}` porque a lista já chega filtrada pelo hook.
- Ao fechar o popover, o componente limpa `searchValue` para restaurar a lista padrão na próxima abertura.
- Ao selecionar um item, ele dispara `setSelectedUserId`, limpa `searchValue` e fecha o popover na mesma interação.

**Usage**

```tsx
import { AdminUserCombobox } from "@/components/admin/admin-user-combobox";

<AdminUserCombobox
  users={visibleUsers}
  selectedUser={selectedUser}
  setSelectedUserId={setSelectedUserId}
  searchValue={searchValue}
  setSearchValue={setSearchValue}
  isSearchingUsers={isSearchingUsers}
  searchError={searchError}
/>;
```

## CreditCardStatementList

**Name**: `CreditCardStatementList`

**Import**: `@/components/credit-card-statement-list`

**Parameters**

- `transactions` (`SerializedTransaction[]`): Página acumulada de transações já carregadas para o cartão selecionado.
- `hasMore` (`boolean`): Controla se ainda existe próxima página e se o rodapé deve renderizar o sentinel/botão.
- `isFetchingNextPage` (`boolean`): Exibe o estado de carregamento incremental sem esconder as linhas já renderizadas.
- `fetchNextPage` (`() => Promise<unknown>`): Callback usado tanto pelo `IntersectionObserver` quanto pelo botão `Carregar mais`.

**Behavior**

- Agrupa as transações por data com divisores iguais aos do extrato tradicional.
- Observa um sentinel no rodapé com `rootMargin` antecipado para carregar a próxima página antes do usuário chegar no fim.
- Mantém o botão `Carregar mais` como fallback manual quando ainda há páginas e o auto-load não disparou.

## DrawerContent

**Name**: `DrawerContent`

**Import**: `@/components/ui/drawer`

**Parameters**

- `title` (`ReactNode`, optional): Renders an automatic `DrawerHeader` + `DrawerTitle`.
- `description` (`ReactNode`, optional): Renders an automatic `DrawerDescription` below the title.
  - `DrawerDescription` is rendered as a sibling right after `DrawerHeader` (outside the header wrapper).
  - `headerClassName` applies only to `DrawerHeader` (title/title-icon row), not to the description node.
- `titleIcon` (`ReactNode`, optional): Renders a decorative icon badge (`h-10 w-10 rounded-full bg-muted`) next to `title`.
  - Use `@phosphor-icons/react` by default for this slot.
  - `titleIcon` is ignored when `title` is not provided.
- `headerClassName` (`string`, optional): Extra classes for the auto `DrawerHeader`.
- `titleClassName` (`string`, optional): Extra classes for the auto `DrawerTitle`.
- `descriptionClassName` (`string`, optional): Extra classes for the auto `DrawerDescription`.
- `titleIconBadgeClassName` (`string`, optional): Extra classes for the icon badge wrapper.
- `titleRowClassName` (`string`, optional): Extra classes for the row that contains icon + title.
- `contentAnimationKey` (`React.Key`, optional): Enables cross-fade animation when the drawer content changes between steps.
- `stickyAction` (`{ label: string; onClick: () => void; disabled?: boolean; loading?: boolean }`, optional): Renders a single CTA in the fixed drawer footer.
- `stickyFooter` (`ReactNode`, optional): Renders a custom footer (for example, 2+ buttons). Takes precedence over `stickyAction`.
- `stickyFooterAnimationKey` (`React.Key`, optional): Enables cross-fade animation for sticky footer content changes.
- Dev-only guardrail: mixing auto-header props (`title`/`description`) with a manual `<DrawerHeader>` in the same `DrawerContent` emits a `console.warn`.

**Usage**

```tsx
import { DrawerContent } from "@/components/ui/drawer";
import { Users } from "@phosphor-icons/react";

<DrawerContent title="Configurações">{/* conteúdo do drawer */}</DrawerContent>;

<DrawerContent
  title="Notificações"
  description="Escolha como você quer receber alertas."
>
  {/* conteúdo do drawer */}
</DrawerContent>;

<DrawerContent
  title="Grupo"
  titleIcon={<Users className="h-5 w-5 text-foreground" />}
  titleClassName="text-lg font-medium tracking-normal"
>
  {/* conteúdo do drawer */}
</DrawerContent>;

<DrawerContent
  stickyAction={{
    label: "Confirmar",
    onClick: handleConfirm,
    disabled: !canSubmit,
    loading: isSubmitting,
  }}
>
  {/* conteúdo do drawer */}
</DrawerContent>;

// Fallback manual (casos especiais/customizados)
<DrawerContent>
  <DrawerHeader className="py-4">
    <DrawerTitle>Título custom</DrawerTitle>
  </DrawerHeader>
  {/* conteúdo custom */}
</DrawerContent>;
```

**Nota sobre spacing**

- `DrawerHeader` defaults to `pt-12 pb-10`.
- For legacy/manual layouts that expect tighter spacing, override via `className` (example above with `py-4`).

## Drawer

**Name**: `Drawer`

**Import**: `@/components/ui/drawer`

**Parameters**

- `repositionInputs` (`boolean`, optional): Native Vaul prop.
- `shouldScaleBackground` (`boolean`, optional): Controls background scaling while drawer is open (default: `true`).

**Usage**

```tsx
import { Drawer } from "@/components/ui/drawer";

<Drawer repositionInputs={false} open={open} onOpenChange={setOpen}>
  {/* drawer content */}
</Drawer>;
```

## DrawerSuccessState

**Name**: `DrawerSuccessState`

**Import**: `@/components/ui/drawer`

**Parameters**

- `icon` (`ReactNode`): Icon rendered in the success state. Use `@phosphor-icons/react` by default for this slot.
- `title` (`string`): Success title text.
- `description` (`string`): Success supporting description.
- `className` (`string`, optional): Extra classes for the outer wrapper.
- `contentClassName` (`string`, optional): Extra classes for the internal content container.
- `children` (`ReactNode`, optional): Optional actions/content rendered below the empty-state block.

**Usage**

```tsx
import { DrawerSuccessState } from "@/components/ui/drawer";
import { CheckCircle } from "@phosphor-icons/react";

<DrawerSuccessState
  icon={<CheckCircle className="h-5 w-5 text-primary" />}
  title="Pagamento registrado"
  description="Seu pagamento foi registrado com sucesso."
>
  <Button className="mt-4 w-full">Fechar</Button>
</DrawerSuccessState>;
```

## CategoryIcon

**Name**: `CategoryIcon`

**Import**: `@/components/category-icon`

**Parameters**

- `categoryName` (string): Nome da categoria (normalizado internamente para exibição).
- `type` (`"expenses" | "income" | undefined`): Tipo usado para resolver cores/ícones em casos especiais.
- `size` (`"sm" | "md" | "lg"`, optional): Tamanho do ícone (default: `"md"`).
- `showCircle` (boolean, optional): Renderiza fundo circular quando `true` (default: `true`).
- `backgroundColor` (string, optional): Sobrescreve a cor de fundo quando necessário.

**Acessibilidade**

- O componente é decorativo por padrão e renderiza com `aria-hidden="true"`.
- O texto da categoria deve ser exposto por elementos de texto adjacentes no layout.

**Usage**

```tsx
import { CategoryIcon } from "@/components/category-icon";

<CategoryIcon
  categoryName="Restaurantes e bares"
  type="expenses"
  size="lg"
  showCircle
/>;
```

## Category Normalization Rules

- Frontend and API consumers should treat `"Outros"` as the only canonical uncategorized label.
- Legacy values (`"__UNCATEGORIZED__"`, `"Sem categoria"`, `"Serviços"`) are read-compatible only and must not be written by new flows.
- `normalizeCategoryForDisplay` must be applied before rendering category strings received from DB-backed endpoints that can still contain legacy data.
- Category filter behavior for `"Outros"` must include canonical `"Outros"` and transient `null` rows while async categorization is pending.

## Category Display & Style Helpers

**Modules**

- `@/lib/categories/category-display`
- `@/lib/categories/category-summary`
- `@/lib/categories/category-style`

**Purpose**

- `category-display` centraliza o contrato de categoria entre storage e display.
- `category-summary` centraliza agregação e cálculo de porcentagens para listas de categoria.
- `category-style` é a fonte única de verdade de estilo visual por categoria.

**Category Normalization Contract**

- `normalizeCategoryForStorage`:
  - Converte `null`, `undefined`, string vazia, `__UNCATEGORIZED__`, `"Sem categoria"` e `"Serviços"` para `"Outros"` de forma incondicional.
  - Elegibilidade de fluxo é responsabilidade do caller (por exemplo, filtros da query de categorização).
  - Mantém categorias canônicas em formato persistível.
- `normalizeCategoryForDisplay`:
  - Converte `__UNCATEGORIZED__`, aliases legados e `null` para `"Outros"`.
  - Garante payloads de UI com rótulos canônicos e seguros para exibição.
- `getCategoryFilterLabels("Outros")` retorna `["Outros"]`; a inclusão de `null` para pendências de categorização é aplicada na query layer.

**Visual Source of Truth**

- Use `getCategoryColors(category, type)` como fonte principal para cores.
- Para badges, use `getCategoryBadgeStyle(category, type)` (adapter derivado de `getCategoryColors`, sem map duplicado).
- `getCategoryColor` e `EXPENSE_CATEGORY_COLORS*` ficaram somente como compatibilidade legada (deprecados).

**Usage**

```ts
import {
  getCategoryFilterLabels,
  normalizeCategoryForStorage,
  normalizeCategoryForDisplay,
} from "@/lib/categories/category-display";
import {
  addCategoryPercentages,
  normalizeCategoryCollection,
} from "@/lib/categories/category-summary";
import type { CategorySummaryItem } from "@/lib/categories/category-summary";
import {
  getCategoryBadgeStyle,
  getCategoryColors,
  getCategoryIcon,
} from "@/lib/categories/category-style";

const rawCollection: CategorySummaryItem[] = [
  { name: "Café", value: 20 },
  { name: "Alimentação", value: 10 },
];
const normalizedCollection = normalizeCategoryCollection(rawCollection);
const categoriesForList = addCategoryPercentages(normalizedCollection);
const storedCategory = normalizeCategoryForStorage(rawCategory);
const normalized = normalizeCategoryForDisplay(rawCategory);
const labelsForQuery = getCategoryFilterLabels(normalized);
const colors = getCategoryColors(normalized, "expenses");
const badge = getCategoryBadgeStyle(normalized, "expenses");
const Icon = getCategoryIcon(normalized, "expenses");
```
