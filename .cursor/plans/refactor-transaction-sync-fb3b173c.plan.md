<!-- fb3b173c-4580-45da-9601-f0780a492941 e4bdbc15-ee17-4708-99b8-b8e3deada7ad -->

# Refactor Transaction Sync Architecture

## Overview

Consolidate duplicated transaction sync logic between manual sync (API routes) and cron job into shared core functions with automatic categorization support.

## Implementation Plan

### 1. Create Unified Transaction Sync Helper

**File**: `src/lib/unified-transaction-sync.ts`

Create the helper function that:

- Reads from Transaction and CreditCardTransaction tables (raw Open Finance data)
- Transforms to UnifiedTransactions format
- Identifies bill payments and investments
- Categorizes transactions using the existing categorization system
- Saves to UnifiedTransactions table WITH category field populated
- Uses batch operations for performance
- Runs asynchronously without blocking

Key function: `syncAndCategorizeUnifiedTransactionsForUser(userId: string): Promise<void>`

IMPORTANT: Transaction and CreditCardTransaction tables remain unchanged (no category field). Only UnifiedTransactions has categories.

### 2. Create Transaction Sync Core

**File**: `src/lib/transaction-sync-core.ts`

Create two core functions in a single file:

#### `syncAccountTransactionsCore()`

- Parameters: accountId, consentId, userId, lastTransactionUpdate, getTransactionsFn, mode ('bulk' | 'upsert'), categorize (boolean, default: true)
- Fetches transactions from Open Finance API
- Filters new transactions based on lastTransactionUpdate
- Transforms to database format
- Saves using createMany (bulk) or upsert (individual) based on mode
- Updates account.lastTransactionUpdate timestamp
- Triggers categorization if enabled

#### `syncCreditCardTransactionsCore()`

- Same structure as above but for credit card transactions
- Handles bill syncing first
- Handles credit card specific fields (billId, payeeMCC, etc.)

### 3. Refactor Manual Sync - Accounts

**File**: `src/lib/transactions.ts`

Replace the entire `updateTransactions()` implementation to:

- Keep authentication/authorization logic
- Call `syncAccountTransactionsCore()` with mode: 'upsert' and categorize: true
- Return serialized transactions to frontend

Lines ~104-164 will be replaced with core function call.

### 4. Refactor Manual Sync - Credit Cards

**File**: `src/lib/credit-card-transactions.ts`

Replace the `updateCreditCardTransactions()` implementation to:

- Keep authentication/authorization logic
- Call `syncCreditCardTransactionsCore()` with mode: 'upsert' and categorize: true
- Return serialized transactions to frontend

Lines ~122-220 will be replaced with core function call.

### 5. Refactor Cron Job

**File**: `src/lib/cron-sync.ts`

Replace direct transaction sync logic:

- Lines ~143-236: Replace account sync with call to `syncAccountTransactionsCore()` with mode: 'bulk' and categorize: true
- Lines ~239-350: Replace credit card sync with call to `syncCreditCardTransactionsCore()` with mode: 'bulk' and categorize: true

Keep the parallel processing structure (Promise.all) but delegate the actual sync to core functions.

## Benefits

- Single source of truth for transaction sync logic
- Automatic categorization in one place
- Easier to maintain and extend
- Consistent behavior across manual and cron sync
- Performance optimizations per context (bulk vs upsert)

## Files Modified

1. `src/lib/unified-transaction-sync.ts` (new)
2. `src/lib/transaction-sync-core.ts` (new)
3. `src/lib/transactions.ts` (refactored)
4. `src/lib/credit-card-transactions.ts` (refactored)
5. `src/lib/cron-sync.ts` (refactored)

### To-dos

- [ ] Create src/lib/unified-transaction-sync.ts with syncAndCategorizeUnifiedTransactionsForUser function
- [ ] Create src/lib/transaction-sync-core.ts with syncAccountTransactionsCore and syncCreditCardTransactionsCore functions
- [ ] Refactor src/lib/transactions.ts to use syncAccountTransactionsCore
- [ ] Refactor src/lib/credit-card-transactions.ts to use syncCreditCardTransactionsCore
- [ ] Refactor src/lib/cron-sync.ts to use both core functions
