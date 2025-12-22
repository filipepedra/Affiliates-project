# Frontend Components

## EmptyState

**Name**: `EmptyState`

**Import**: `@/components/empty-state`

**Parameters**

- `iconName` (ReactNode): Icon or emoji shown inside the circle.
- `titleText` (string): Title text for the empty state.
- `bodyText` (string): Supporting description text.
- `ctaText` (string, optional): Call-to-action label.
- `ctaFunction` (() => void, optional): Handler for the CTA button.

**Usage**

```tsx
import { EmptyState } from "@/components/empty-state";

<EmptyState
  iconName="🧾"
  titleText="Nenhum gasto dividido"
  bodyText="Adicione gastos do casal para começar a acompanhar as divisões feitas nos últimos 30 dias."
  ctaText="Adicionar gastos"
  ctaFunction={() => setDrawerOpen(true)}
/>;
```
