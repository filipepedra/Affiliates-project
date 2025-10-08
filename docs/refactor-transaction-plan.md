# Refactor Transaction Categorization Plan

## Overview

Move categorization logic from `src/app/admin/teste-categorizador/page.tsx` to production-ready backend modules in `lib/transactions/categorization/`.

## File Structure

### 1. Create Type Definitions

**File:** `src/lib/transactions/types.ts` (append to existing)

Add categorization types:

- `CreditCardDebitIdentifier` (lines 51-62)
- `AccountDebitIdentifierGeneric` (lines 64-76)
- `AccountDebitIdentifierPJ` (lines 78-91)
- `AccountCreditIdentifierGeneric` (lines 93-105)
- `AccountCreditIdentifierPJ` (lines 107-122)
- `ClassificationResult` (lines 136-140)
- `EmpresaData` (lines 124-134)

### 2. Create LLM Caller Abstraction

**File:** `src/lib/transactions/categorization/llm-caller.ts` (new)

Smart LLM caller that works in both browser and server contexts:

```typescript
export async function callLLM(prompt: string): Promise<string> {
  if (typeof window !== "undefined") {
    // Client-side: use fetch to call API endpoint
    const res = await fetch("/api/categorize-transaction", {...});
    return data.response;
  } else {
    // Server-side: call langchainModel directly
    const response = await langchainModel.invoke(prompt);
    return response.content;
  }
}
```

This allows the same categorization functions to work in:

- Browser (admin page, components)
- API routes (server-side)
- Cron jobs (cron-sync.ts)
- Scripts (sync-unified-transactions.ts)

### 3. Create Shared Utilities

**File:** `src/lib/transactions/categorization/utils.ts` (new)

Extract utility functions:

- `createMccMap()` - Build MCC lookup map from JSON data (lines 163-171)
- `normalize()` - Text normalization (lines 819-832)
- `classifyByTransactionName()` - Name-based classification (lines 835-865)
- `formatCreditCategoriesForPrompt()` - Format categories for LLM (lines 809-816)

### 4. Credit Card Transaction Categorization

**File:** `src/lib/transactions/categorization/credit-card-transaction-categorization.ts` (new)

Export functions:

- `creditCardDebitIdentifier()` - Main analysis function (lines 185-318)
- `creditCardDebitClassifierGeneric()` - Generic classifier (lines 1424-1498)
- `creditCardDebitClassifierIfood()` - iFood-specific classifier (lines 1500-1574)
- `creditCardDebitClassifierApple()` - Apple-specific classifier (lines 1576-1630)
- `creditCardCreditClassifier()` - Credit transaction classifier (lines 868-922)
- `creditCardTransactionCategorization()` - Main orchestrator (lines 1632-1706)

Dependencies:

- Import MCC_MAP from utils
- Import types from `../types`
- Use `/api/categorize-transaction` endpoint

### 5. Account Transaction Categorization

**File:** `src/lib/transactions/categorization/account-transaction-categorization.ts` (new)

Export functions:

- `accountDebitIdentifierGeneric()` - Generic debit identifier (lines 320-448)
- `accountDebitIdentifierPJ()` - Legal entity debit identifier (lines 450-569)
- `accountCreditIdentifierGeneric()` - Generic credit identifier (lines 571-682)
- `accountCreditIdentifierPJ()` - Legal entity credit identifier (lines 684-807)
- `accountIdentifier()` - Main identifier router (lines 1187-1284)
- `accountDebitClassifier()` - Debit classifier (lines 1315-1422)
- `accountCreditClassifier()` - Credit classifier (lines 925-1185)
- `accountClassifier()` - Main classifier router (lines 1286-1312)

Dependencies:

- Import utilities from `./utils`
- Import types from `../types`
- Import `consultarCNPJ` from `@/lib/brasil-api`
- Import category examples from JSON data
- Use `/api/categorize-transaction` endpoint

### 6. Create API Endpoint

**File:** `src/app/api/categorize-transaction/route.ts` (new)

Rename and adapt from `/api/teste-categorizador`:

- Keep same structure using `langchainModel`
- Accept generic prompts for categorization
- Return structured JSON responses

### 7. Update Admin Test Page

**File:** `src/app/admin/teste-categorizador/page.tsx`

- Remove all extracted functions and types
- Import categorization functions from new modules:
  - `import { creditCardTransactionCategorization } from '@/lib/transactions/categorization/credit-card-transaction-categorization'`
  - `import { accountIdentifier, accountClassifier } from '@/lib/transactions/categorization/account-transaction-categorization'`
- Keep only UI/state management logic and transaction loading

## Key Implementation Notes

1. **API Endpoint**: All categorization functions call the same LLM endpoint, so they'll use `/api/categorize-transaction` instead of `/api/teste-categorizador`

2. **Data Dependencies**: Import JSON data files at module level:
   - `mcc_codes.json` (for MCC map)
   - `credit_card_debit_categories_examples.json`
   - `account_debit_categories_examples.json`
   - `account_credit_categories_examples.json`

3. **Console Logging**: Preserve all console.log statements for debugging

4. **Error Handling**: Maintain existing try-catch patterns

5. **Export Pattern**: Export all main functions as named exports for flexibility

## Results

### Files Created/Modified:

- ✅ `src/lib/transactions/types.ts` (+91 lines)
- ✅ `src/lib/transactions/categorization/llm-caller.ts` (57 lines)
- ✅ `src/lib/transactions/categorization/utils.ts` (98 lines)
- ✅ `src/lib/transactions/categorization/credit-card-transaction-categorization.ts` (462 lines)
- ✅ `src/lib/transactions/categorization/account-transaction-categorization.ts` (906 lines)
- ✅ `src/app/api/categorize-transaction/route.ts` (65 lines)
- ✅ `src/app/admin/teste-categorizador/page.tsx` (reduced from 2566 to 943 lines)

### Impact:

- **Code organization**: 1,523 lines of categorization logic now in reusable modules
- **Admin page**: 62% smaller (2566 → 943 lines)
- **No linting errors**: All files pass linting
- **Reusability**: Categorization functions can now be used in:
  - ✅ Admin UI (client-side)
  - ✅ API routes (server-side)
  - ✅ Cron jobs (`cron-sync.ts`)
  - ✅ Scripts (`sync-unified-transactions.ts`)

## Usage Examples

### In Admin UI (Client-side):

```typescript
import { creditCardTransactionCategorization } from "@/lib/transactions/categorization/credit-card-transaction-categorization";

const result = await creditCardTransactionCategorization(
  transactionName,
  amount,
  date,
  mcc,
  creditDebitType
);
```

### In Cron Jobs (Server-side):

```typescript
import {
  accountIdentifier,
  accountClassifier,
} from "@/lib/transactions/categorization/account-transaction-categorization";

const identifier = await accountIdentifier(
  description,
  amount,
  date,
  creditDebitType
);
const classifier = await accountClassifier(identifier.summary, creditDebitType);
```

### In API Routes (Server-side):

```typescript
import { callLLM } from "@/lib/transactions/categorization/llm-caller";

const response = await callLLM(prompt); // Works automatically in server context
```

## Architecture Benefits

1. **Universal Compatibility**: Same functions work in browser and Node.js
2. **No Code Duplication**: Single source of truth for categorization logic
3. **Easy Maintenance**: Changes in one place affect all usage
4. **Better Testing**: Isolated functions are easier to unit test
5. **Performance**: Dynamic imports avoid loading unnecessary code
6. **Type Safety**: Full TypeScript support across all contexts
