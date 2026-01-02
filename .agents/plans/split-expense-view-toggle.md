# Plan: Split Expense View Toggle for /financas Page

## Summary

Add a toggle (Tabs) with 3 options on the `/financas` page to control how split expenses are displayed. **The toggle only appears in the "Gastos" (Expenses) view** - not in Entradas (Income), Resultado (Results), Cartões (Cards), or Contas (Accounts).

### Tabs and Behavior:

| Tab                       | Regular expenses | Split (user paid) | Split (other paid) |
| ------------------------- | ---------------- | ----------------- | ------------------ |
| **Meus** (default)        | ✅ Full amount   | ❌ Hidden         | ❌ Hidden          |
| **Compartilhados**        | ❌ Hidden        | ✅ Full amount    | ✅ Full amount     |
| **Meus + Compartilhados** | ✅ Full amount   | ✅ User's share   | ✅ User's share    |

**Tab order:** `[Meus] [Compartilhados] [Meus + Compartilhados]`

**UI for split transactions:** Split icon (👥) + primary amount (user's share) + secondary gray text (total amount)

---

## Architecture

### Key Decisions

1. **New endpoint `/api/user-splits`** - Fetches all splits from all user's groups
2. **Frontend aggregation** - Backend returns raw data, frontend applies toggle logic
3. **Local state** - Toggle doesn't persist (resets on reload, default = 'mine')
4. **Context API** - Propagates toggle mode to child components

### Data Flow

```
FinancesView
  ├── [splitMode state] ──────────────> SplitModeContext.Provider
  ├── useUnifiedTransactions("expenses")
  ├── useUserSplits() (NEW)
  │
  ├── Merge: combine transactions with split info
  │
  ├── MonthlyAnalysis ← chartData calculated with splitMode
  ├── CategoryList ← categories aggregated with splitMode
  └── CategoryTransactionList ← transactions with splitInfo
```

---

## New Files

### 1. `src/app/api/user-splits/route.ts`

Backend endpoint that fetches all user's splits across all groups.

**Purpose:** Current endpoint (`/api/transaction-splits`) only fetches splits from ONE specific group. We need one that fetches from ALL groups at once.

```typescript
// GET /api/user-splits?months=6
// Returns splits where user is a participant (paid OR owes)
// Filters by voidedAt: null and last N months
```

### 2. `src/hooks/use-user-splits.ts`

React Query hook to fetch user's splits.

**Purpose:** Encapsulates fetch logic with caching, loading state, and error handling. Pattern already used in project (e.g., `useAccounts`, `useCreditCards`).

```typescript
export function useUserSplits(months?: number) {
  // Returns { splits, splitsByTransactionId, isLoading, error }
  // splitsByTransactionId: Map<unifiedTransactionId, UserSplitInfo>
}
```

### 3. `src/lib/split-view-utils.ts`

Pure utility functions for calculations based on mode.

**Purpose:** Separates business logic from components. Enables unit testing.

```typescript
export type SplitViewMode = "mine" | "shared" | "mine-and-shared";

export interface UserSplitInfo {
  splitId: string;
  groupName: string;
  totalAmountCents: number;
  userShareAmountCents: number;
  paidByCurrentUser: boolean;
}

export function shouldShowTransaction(
  hasSplit: boolean,
  paidByCurrentUser: boolean,
  mode: SplitViewMode
): boolean;

export function getDisplayAmount(
  amountCents: number,
  splitInfo: UserSplitInfo | undefined,
  mode: SplitViewMode
): { primary: number; secondary?: number };
```

### 4. `src/components/finances/SplitModeToggle.tsx`

Toggle UI component (Tabs from shadcn/ui).

**Purpose:** Isolated component for the toggle, keeps `FinancesView` cleaner.

```typescript
// Order: [Meus] [Compartilhados] [Meus + Compartilhados]
// Values: 'mine' | 'shared' | 'mine-and-shared'
// Default: 'mine'
```

### 5. `src/components/finances/SplitModeContext.tsx`

React Context to propagate toggle mode.

**Purpose:** Avoids passing `splitMode` as prop through cascade (prop drilling). Internal components like `TransactionItem` can access mode directly via `useSplitMode()`.

```typescript
export const SplitModeContext = createContext<SplitViewMode>("mine");
export const useSplitMode = () => useContext(SplitModeContext);
```

---

## Modified Files

### 1. `src/components/finances/FinancesView.tsx`

**Changes:**

- Add `splitMode` state (default: 'mine')
- Call `useUserSplits()`
- Wrap content with `SplitModeContext.Provider`
- Add `SplitModeToggle` below title **only when `currentView === "financas"`**
- Modify `expenseChartData` calculation to apply splitMode logic
- Modify category data passed to `CategoryList`
- Pass `splitsByTransactionId` to `CategoryTransactionList`

### 2. `src/components/category-transaction-list.tsx`

**Changes:**

- Add prop `splitsByTransactionId?: Map<string, UserSplitInfo>`
- Modify `TransactionItem` to:
  - Accept optional `splitInfo`
  - Show split icon (Users from lucide-react)
  - Display primary amount (user's share) + secondary amount (total)

### 3. `src/lib/api.ts`

**Changes:**

- Add `getUserSplits(months?: number)` function

---

## Step-by-Step Implementation

### Phase 1: Backend (API)

1. Create `src/app/api/user-splits/route.ts`
2. Add `getUserSplits()` to `src/lib/api.ts`
3. Test endpoint manually

### Phase 2: Data Layer

4. Create `src/lib/split-view-utils.ts` with types and functions
5. Create `src/hooks/use-user-splits.ts`
6. Write unit tests for calculation functions

### Phase 3: UI Components

7. Create `src/components/finances/SplitModeContext.tsx`
8. Create `src/components/finances/SplitModeToggle.tsx`

### Phase 4: Integration

9. Modify `FinancesView.tsx`:
   - State + context + toggle
   - Integrate `useUserSplits()`
   - Apply split mode to chart data
   - Apply split mode to categories
10. Modify `category-transaction-list.tsx`:
    - Split indicator in `TransactionItem`
    - Dual amount display (share + total)

### Phase 5: Testing

11. Test all 3 modes manually
12. Verify monthly totals update correctly
13. Verify category breakdown updates correctly
14. Test navigation between months

---

## Component Architecture Summary

```
FinancesView
  ├── useState(splitMode)           ← local state
  ├── useUserSplits()               ← fetch data (hook #2 → API #1)
  ├── SplitModeContext.Provider     ← propagate mode (#5)
  │     ├── SplitModeToggle         ← tabs UI (#4)
  │     ├── MonthlyAnalysis         ← uses utils (#3) for totals
  │     ├── CategoryList            ← uses utils (#3) for categories
  │     └── CategoryTransactionList
  │           └── TransactionItem   ← uses useSplitMode() from context
```

---

## Critical Files (Reference)

- `src/components/finances/FinancesView.tsx` - Main component
- `src/components/category-transaction-list.tsx` - Transaction list
- `src/hooks/use-unified-transactions.ts` - Existing hook pattern
- `src/app/api/transaction-splits/route.ts` - Existing splits API pattern
- `src/lib/expense-splitting/types.ts` - Existing split types
- `prisma/schema.prisma` - TransactionSplit and TransactionSplitParticipant models
