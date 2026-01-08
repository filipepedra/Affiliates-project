# Plan: Fix Expense Sorting in Expense Splitting Screen

## Problem

Expenses in expense splitting screen (`/dividir-gastos/[groupId]/gastos`) are displayed in order they were added to group (based on `createdAt`), but they should be displayed in chronological order based on original transaction date (based on `transactionDateTime`).

**Problem example:**

- Current order: Dec 17, 08:24, Dec 17, 07:41, Dec 02, 02:41, Dec 13, 20:59... (creation order)
- Expected order: Dec 17, 08:24, Dec 17, 07:41, Dec 14, 12:35, Dec 13, 21:35... (chronological descending order)

## Code Analysis

### Problem Location

**File**: `src/app/api/transaction-splits/route.ts`

**Line 65** (GET function):

```typescript
orderBy: { createdAt: "desc" },
```

This ordering causes most recently created splits to appear first, regardless of original transaction date.

### Data Structure

The `TransactionSplit` model is related to `UnifiedTransactions`, which has the `transactionDateTime` field:

```prisma
model TransactionSplit {
  id                   String                     @id @default(cuid())
  unifiedTransactionId String
  groupId              String
  createdAt            DateTime                   @default(now())
  // ...
  unifiedTransaction   UnifiedTransactions        @relation("UnifiedTransactionSplit", fields: [unifiedTransactionId], references: [id])
}

model UnifiedTransactions {
  transactionDateTime            DateTime
  // ...
  @@index([userId, transactionDateTime])
}
```

### Impact

- **Main file**: `src/app/api/transaction-splits/route.ts` (backend API)
- **Consumer file**: `src/app/dividir-gastos/[groupId]/gastos/page.tsx` (frontend - only consumes API, no changes needed)
- **Intermediate hook**: `src/hooks/use-transaction-splits.ts` (only consumes API, no changes needed)

## Proposed Solution

Change the ordering in the transaction-splits GET API to use the transaction date (`transactionDateTime`) instead of the split creation date.

### Required Change

**File**: `src/app/api/transaction-splits/route.ts`

**Line 65**, replace:

```typescript
orderBy: { createdAt: "desc" },
```

With:

```typescript
orderBy: {
  unifiedTransaction: {
    transactionDateTime: "desc"
  }
},
```

## Implementation Plan

### Phase 1: Preparation

1. **Verify development environment**
   - Confirm server is running at `localhost:3000`
   - Check if there are existing tests for GET endpoint

2. **Document current behavior**
   - Note that currently sorting is by `createdAt: "desc"`
   - Note that this change is a breaking change in ordering

### Phase 2: Implementation

1. **Modify API route**
   - Edit `src/app/api/transaction-splits/route.ts`
   - Change line 65 from `orderBy: { createdAt: "desc" }` to `orderBy: { unifiedTransaction: { transactionDateTime: "desc" } }`

2. **Check if tests need updates**
   - Review `src/app/api/transaction-splits/route.test.ts`
   - Add a new test case that verifies correct ordering (optional but recommended)

### Phase 3: Testing

1. **Manual browser testing**
   - Navigate to `http://localhost:3000/dividir-gastos/[groupId]/gastos`
   - Verify that expenses are now in chronological order
   - Confirm that the most recent transaction appears first
   - Check multiple transactions on the same day to confirm hourly ordering

2. **Automated testing (if available)**
   - Run `npm run test` to ensure no regression
   - Check test logs specific to transaction-splits

### Phase 4: Validation

1. **Performance verification**
   - The `transactionDateTime` field has an index (`@@index([userId, transactionDateTime])`), so ordering should be efficient
   - Verify that the query is not slow with the new ordering

2. **Edge case verification**
   - Transactions with the same date and time
   - Transactions from different years
   - Null transactions (though they shouldn't exist due to constraints)

### Phase 5: Documentation and Finalization

1. **Run lint and typecheck**
   - `npm run lint` to check ESLint compliance
   - `npx tsc --noEmit` to check TypeScript types

2. **Format code**
   - `npm run format` to apply Prettier

3. **Update documentation if necessary**
   - If there's documentation mentioning ordering, update it

## Technical Considerations

### Performance

- The `transactionDateTime` field has a composite index `[userId, transactionDateTime]`
- The current query already filters by group and active member, so the index will be used
- There should be no performance degradation

### Prisma Syntax

In Prisma, to sort by a nested relation field, use the syntax:

```typescript
orderBy: {
  relationName: {
    fieldName: "asc" | "desc";
  }
}
```

### Backward Compatibility

- This is a visible behavior change for users
- Users accustomed to creation order will notice the difference
- The new ordering (chronological) makes more sense from a UX perspective

## Suggested Tests (Optional)

If you want to add automated tests to ensure ordering:

```typescript
it("orders splits by transaction date (most recent first)", async () => {
  // Create 3 transactions with different dates
  const tx1 = await createTransaction({
    transactionDateTime: new Date("2025-12-15T10:00:00Z"),
  });
  const tx2 = await createTransaction({
    transactionDateTime: new Date("2025-12-10T14:00:00Z"),
  });
  const tx3 = await createTransaction({
    transactionDateTime: new Date("2025-12-20T08:00:00Z"),
  });

  // Create splits for the transactions (in different order)
  await createSplit({ unifiedTransactionId: tx2.id }); // created first
  await createSplit({ unifiedTransactionId: tx1.id }); // created second
  await createSplit({ unifiedTransactionId: tx3.id }); // created third

  // Fetch splits
  const request = new Request(
    `http://localhost/api/transaction-splits?groupId=${groupId}`
  );
  const response = await GET(request as Request);
  const { data } = await response.json();

  // Verify ordering by transaction date (most recent first)
  expect(data[0].unifiedTransactionId).toBe(tx3.id);
  expect(data[1].unifiedTransactionId).toBe(tx1.id);
  expect(data[2].unifiedTransactionId).toBe(tx2.id);
});
```

## Implementation Summary

**File to modify**: `src/app/api/transaction-splits/route.ts` (line 65)

**Change**:

```diff
- orderBy: { createdAt: "desc" },
+ orderBy: {
+   unifiedTransaction: {
+     transactionDateTime: "desc"
+   }
+ },
```

**Complexity**: Low (one line change)

**Risk**: Low (only changes ordering, doesn't affect business logic)

**Required tests**: Manual browser testing + check existing tests

## Validation Commands

After implementation:

```bash
# Check types
npx tsc --noEmit

# Check lint
npm run lint

# Format code
npm run format

# Run tests
npm run test
```
